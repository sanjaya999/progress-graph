import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  checkCredentials,
  cleanCode,
  describeAuthFailure,
  describeCodeFailure,
  pendingFromFailure,
  pendingFromRegister,
} from '../authErrors.ts';

const apiError = (status: number, message = 'raw server text', extra: object = {}) =>
  Object.assign(new Error(message), { status }, extra);

describe('checkCredentials', () => {
  test('a well-formed sign-in passes', () => {
    assert.equal(checkCredentials('login', '  me@example.com ', 'x'), null);
  });

  test('points at the email field first', () => {
    assert.equal(checkCredentials('login', '', '')?.field, 'email');
    assert.equal(checkCredentials('login', 'me@example', 'secret')?.field, 'email');
  });

  test('asks for a password', () => {
    assert.deepEqual(checkCredentials('login', 'me@example.com', ''), {
      field: 'password',
      message: 'Enter your password.',
    });
  });

  test('only a new account needs 8 characters', () => {
    assert.equal(checkCredentials('login', 'me@example.com', 'short'), null);
    assert.deepEqual(checkCredentials('register', 'me@example.com', 'short'), {
      field: 'password',
      message: 'Use at least 8 characters.',
    });
    assert.equal(checkCredentials('register', 'me@example.com', '12345678'), null);
  });
});

describe('describeAuthFailure', () => {
  test('a wrong password never shows the raw server text', () => {
    const problem = describeAuthFailure('login', apiError(401, 'Invalid email or password'));
    assert.equal(problem.field, null);
    assert.equal(problem.message, 'That email and password don’t match. Try again.');
  });

  test('a taken email belongs to the email field', () => {
    assert.deepEqual(describeAuthFailure('register', apiError(409, 'Email is already registered')), {
      field: 'email',
      message: 'There’s already an account with this email. Sign in instead.',
    });
  });

  test('network, rate limit and server failures read plainly', () => {
    assert.match(describeAuthFailure('login', apiError(0)).message, /Can’t connect/);
    assert.match(describeAuthFailure('login', apiError(429)).message, /Too many tries/);
    assert.match(describeAuthFailure('register', apiError(503)).message, /on our end/);
    assert.match(describeAuthFailure('login', apiError(400)).message, /Check your email and password/);
  });

  test('keeps the app’s own messages, such as Google being off', () => {
    const problem = describeAuthFailure('login', new Error('Google sign-in isn’t enabled on this server.'));
    assert.deepEqual(problem, { field: null, message: 'Google sign-in isn’t enabled on this server.' });
  });

  test('falls back for anything else', () => {
    assert.equal(describeAuthFailure('login', 'boom').message, 'Something went wrong. Try again.');
  });
});

describe('pendingFromRegister', () => {
  test('a session from an older server signs in as before', () => {
    assert.equal(pendingFromRegister({ user: { id: 'u' }, token: 't' }, 'me@example.com'), null);
  });

  test('a newer server opens the code step with its address and cooldown', () => {
    const body = { verificationRequired: true, email: 'me@example.com', expiresInSeconds: 600, cooldownSeconds: 60 };
    assert.deepEqual(pendingFromRegister(body, 'Me@Example.com'), { email: 'me@example.com', cooldown: 60 });
  });

  test('fills in what a partial answer leaves out', () => {
    assert.deepEqual(pendingFromRegister({ verificationRequired: true }, ' Me@Example.com '), {
      email: 'me@example.com',
      cooldown: 60,
    });
  });
});

describe('pendingFromFailure', () => {
  test('an unverified sign-in opens the code step with no cooldown', () => {
    const failure = apiError(403, 'Please verify your email before signing in.', { code: 'EMAIL_NOT_VERIFIED' });
    assert.deepEqual(pendingFromFailure('login', failure, ' Me@Example.com'), { email: 'me@example.com', cooldown: 0 });
  });

  test('signing up again inside the cooldown goes to the code already sent', () => {
    const failure = apiError(429, 'Wait 42 seconds', { code: 'RESEND_COOLDOWN', retryAfterSeconds: 42 });
    assert.deepEqual(pendingFromFailure('register', failure, 'me@example.com'), { email: 'me@example.com', cooldown: 42 });
    assert.equal(pendingFromFailure('login', failure, 'me@example.com'), null);
  });

  test('every other failure stays an error', () => {
    assert.equal(pendingFromFailure('login', apiError(401), 'me@example.com'), null);
    assert.equal(pendingFromFailure('register', apiError(429), 'me@example.com'), null);
    assert.equal(pendingFromFailure('login', null, 'me@example.com'), null);
  });
});

describe('cleanCode', () => {
  test('keeps up to six digits from whatever was pasted', () => {
    assert.equal(cleanCode('123 456'), '123456');
    assert.equal(cleanCode('Code: 482913.'), '482913');
    assert.equal(cleanCode('1234567'), '123456');
    assert.equal(cleanCode('12a'), '12');
  });
});

describe('describeCodeFailure', () => {
  test('shows the server’s words for a wrong, expired or rate-limited code', () => {
    assert.equal(describeCodeFailure(apiError(400, 'That code is not right. 4 tries left.')), 'That code is not right. 4 tries left.');
    assert.equal(describeCodeFailure(apiError(429, 'Too many wrong codes. Send a new one.')), 'Too many wrong codes. Send a new one.');
    assert.equal(describeCodeFailure(apiError(503, 'Could not send your code. Try again in a minute.')), 'Could not send your code. Try again in a minute.');
  });

  test('network and unexpected failures read plainly', () => {
    assert.match(describeCodeFailure(apiError(0)), /Can’t connect/);
    assert.match(describeCodeFailure(apiError(500)), /on our end/);
    assert.equal(describeCodeFailure(apiError(404)), 'Something went wrong. Try again.');
    assert.equal(describeCodeFailure('boom'), 'Something went wrong. Try again.');
  });
});

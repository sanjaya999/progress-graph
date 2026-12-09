import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { checkCredentials, describeAuthFailure } from '../authErrors.ts';

const apiError = (status: number, message = 'raw server text') => Object.assign(new Error(message), { status });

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

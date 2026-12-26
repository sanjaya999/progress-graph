import { Redirect, useLocalSearchParams } from 'expo-router';

import { invitedUsername } from '../src/features/social/people/invite';

/**
 * `https://<site>/open` and `<scheme>://open`, from reminder emails, land on Overview (or sign-in, via
 * its guard). With `?add=username`, from a shared username, on that person.
 */
export default function Open() {
  const add = invitedUsername(useLocalSearchParams().add);
  return <Redirect href={add ? { pathname: '/people', params: { add } } : '/'} />;
}

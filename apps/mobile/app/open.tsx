import { Redirect } from 'expo-router';

/** `https://<site>/open` and `<scheme>://open`, from reminder emails, land on Overview (or sign-in, via its guard). */
export default function Open() {
  return <Redirect href="/" />;
}

import { Redirect } from 'expo-router';

/** Unknown deep links land on Today (or sign-in, via its guard). */
export default function NotFound() {
  return <Redirect href="/" />;
}

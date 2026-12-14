import { storefrontAuth } from './storefrontFirebase';

export async function authenticatedStorefrontFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const user = storefrontAuth.currentUser;
  const headers = new Headers(init.headers);
  if (user) {
    try {
      const idToken = await user.getIdToken();
      if (idToken) {
        headers.set('Authorization', `Bearer ${idToken}`);
      }
    } catch {
      // Proceed without token when Firebase token refresh is unavailable
    }
  }
  return fetch(input, { ...init, headers });
}

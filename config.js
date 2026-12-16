// Built-in sign-in keys, so friends can sign in without registering their own app.
// Outlook: the Azure app registered for Inbox Swipe (personal + work accounts, SPA redirects for
// the hosted site and the extension's fixed ID). Gmail stays bring-your-own: Google only lets
// unverified apps that read mail sign in people listed as test users.
export const SHARED = {
  outlook: 'f15278af-1f90-4e54-bfa8-7cca2e6cdf25',
  gmail: '',
};

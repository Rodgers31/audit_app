# Account registration consent

The account registration notice catalogue starts empty. The existing sign-up
and email confirmation path still works while the catalogue is empty and
the separate Auth project switch is off. The published Terms and Privacy
Policy retain their current wording.

With both settings ready, the browser displays the reviewed notice for
the selected language and asks for an affirmative agreement. The API issues a
short-lived intent covering that notice and email address. The password stays
on the existing browser-to-Supabase PKCE path. Only the private Auth trigger
can consume the intent and attach its receipt to a new account UUID.
The receipt records the approved notice text, language, hash, policy version
links, server timestamp and acceptance path. The trigger removes the
transport token from Auth metadata.

A signed-in account owner with a confirmed email can submit the current
notice separately. This action records a new acceptance timestamp. The
authenticated JSON download includes `profile.terms_acceptance` from the
Auth project's private receipt, or null when no receipt exists. Pending
email confirmation and historic client metadata cannot establish acceptance.
Turning off the offer preserves the receipts already recorded.

Before enabling the offer, review the exact translations and archived policy
versions, the age and guardian process, and the treatment of existing accounts.
Apply and verify the private migration in the Supabase project that owns
`auth.users`. Confirm sign-up email verification and PKCE links with the
project's actual settings. The database enforcement applies to all new
accounts with an email address, including calls outside the web form. Include
any supported Auth admin, invite, and other provider sign-up paths in the
activation review. Keep the code catalogue and database switch off until
those reviews are complete.

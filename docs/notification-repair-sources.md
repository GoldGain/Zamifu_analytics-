# Notification implementation references

The Push API requires an applicationServerKey whose corresponding private key signs the push request. Subscription should follow a user gesture. See [MDN PushManager.subscribe](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe).

The backend uses `web-push` to encrypt payloads and sign VAPID requests; it does not label plaintext as encrypted content. Existing VAPID keys must be preserved rather than regenerated on every call. See [web-push documentation](https://github.com/web-push-libs/web-push).

Analytics uses Supabase Auth IDs corresponding to `profiles.id`; the Learn reference uses custom Learn user identities and separate `learn_*` tables. Sharing a database does not make those identities or table contracts interchangeable.

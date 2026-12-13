# Configuration reference

Everything is configured through environment variables. With Docker Compose, put them in a `.env`
file next to `compose.yml` (start from [`.env.example`](../.env.example)); `compose.yml` passes each
of them through. Nothing needs the admin UI.

Two kinds of variable:

- **Applied to PocketBase on every start** (`hooks/settings.pb.js`): the variable wins over a value
  edited in the admin UI, and an unset or blank variable leaves the stored setting alone. Restart
  the container to change them.
- **Read by the app's own code** (`hooks/lib/*.js`, `docker-entrypoint.sh`): read when needed, so
  they also take effect on restart only, but no setting is stored.

Booleans accept `true`, `yes`, `1` and `on` in any case; anything else, including blank, is false.
`scripts/check-env-docs.sh` (run in CI) fails when the code reads a variable that is missing here
or from `compose.yml`.

## Server

| Variable  | Default                 | Effect                                                                                                                                         |
| --------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `TZ`      | UTC                     | Timezone of the server (an IANA name such as `Europe/Helsinki`). "Today" for an expense created without a date, and the recurring job, use it. |
| `APP_URL` | `http://localhost:8090` | The public address, no trailing slash. Used in the links of emails and in `/sitemap.xml` and `robots.txt`. Set it to your `https://` URL.      |

## Email

Sign-up needs working email unless you turn verification off: an account must verify its address
before it can see anything (see [deployment](deployment.md#email)).

| Variable              | Default       | Effect                                                                                                                         |
| --------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `SMTP_HOST`           | none          | Turns SMTP on with this host (it also turns on invitations by email). Without it, mail goes to the local `sendmail` and fails. |
| `SMTP_PORT`           | `587`         | Port. A non-numeric or non-positive value stops the start.                                                                     |
| `SMTP_USERNAME`       | empty         | SMTP user.                                                                                                                     |
| `SMTP_PASSWORD`       | empty         | SMTP password.                                                                                                                 |
| `SMTP_TLS`            | `false`       | `true` (or `1`) for implicit TLS, usually port 465. Otherwise STARTTLS is negotiated.                                          |
| `MAIL_SENDER_ADDRESS` | stored value  | The From address.                                                                                                              |
| `MAIL_SENDER_NAME`    | `bananasplit` | The From name.                                                                                                                 |

## Accounts and sessions

| Variable                                | Default | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REQUIRE_EMAIL_VERIFICATION`            | on      | Set `false` (or `no`, `0`, `off`) to skip email verification, for a private instance or one without SMTP. New accounts start verified, no verification mail is sent, and registering goes straight into the app. Accounts waiting for verification are verified when the server starts with it off. Turning it back on leaves every account verified so far as it is; only new sign-ups need to verify. **With it off, anyone who can reach the server can sign up with an address they do not own.** Group access is still only through invite links, but treat the address on an account as unconfirmed. Password reset and email change still send mail and need SMTP. Any other value means on. |
| `AUTH_TOKEN_DAYS`                       | `30`    | How long a sign-in lasts, in whole days. Long enough for stretches offline; the app renews it whenever it is online.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `SUPERUSER_EMAIL`, `SUPERUSER_PASSWORD` | none    | Creates an administrator on start, only when there is none yet. Never changes an existing one; remove the password once it exists.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

## Features

| Variable                    | Default                       | Effect                                                                                                                                                                                                                                                 |
| --------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ENABLE_EXPENSE_DOCUMENTS`  | off                           | Receipt photos on expenses. Off hides the section and refuses uploads (403).                                                                                                                                                                           |
| `MAX_DOCUMENTS_PER_GROUP`   | no cap                        | Most photos a group may hold, counting unattached uploads. Blank or `0` for none. A whole number above 0.                                                                                                                                              |
| `ENABLE_GROUP_DELETION`     | off                           | Lets an owner schedule a group for deletion. Off hides it and refuses (403); restoring still works.                                                                                                                                                    |
| `GROUP_DELETION_GRACE_DAYS` | `30`                          | Days between scheduling a deletion and the purge, during which the owner can restore. Accounts use the same period (they are always deletable, whatever `ENABLE_GROUP_DELETION` says). A whole number from 1 to 3650; anything else means the default. |
| `DEFAULT_CURRENCY_CODE`     | `USD`                         | The currency preselected when creating a group (ISO 4217, three letters; anything else means the default).                                                                                                                                             |
| `RATES_API_BASE_URL`        | `https://api.frankfurter.dev` | Where exchange rates come from (Frankfurter v2 API). Browsers never call it; the server does, and caches the answers.                                                                                                                                  |
| `ENABLE_RECEIPT_EXTRACT`    | off                           | Create an expense from a receipt photo (needs `ENABLE_EXPENSE_DOCUMENTS` and `OPENAI_API_KEY`; see [AI features](#ai-features)). Off or unconfigured hides the button and refuses the route.                                                           |
| `ENABLE_CATEGORY_EXTRACT`   | off                           | Reserved for category suggestions from a title (bananasplit#42). Served to the app, which has no such feature yet.                                                                                                                                     |

The flags and the default currency reach the app through the public `GET /api/bananasplit/config`
route, which never carries a secret.

## Sync and integrations

| Variable                     | Default | Effect                                                                                                                                                   |
| ---------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TOMBSTONE_RETENTION_DAYS`   | `90`    | How long a deletion is remembered so offline devices can learn of it. A device away for longer downloads the group again instead of merging. At least 1. |
| `EXTERNAL_ID_RETENTION_DAYS` | `365`   | The same for expenses created with an external id, so a re-run import does not recreate a deleted one. `0` keeps them forever.                           |

## AI features

Reading a receipt photo (`ENABLE_RECEIPT_EXTRACT`) calls an OpenAI-compatible chat completions
endpoint from the server. The key never reaches the browser, and the picture leaves your server
**only** when someone presses "Create from receipt" on a group they can change. Say so in your
privacy policy.

| Variable                       | Default                     | Effect                                                                                                                   |
| ------------------------------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `OPENAI_API_KEY`               | none                        | The provider's key. Without it the feature is off and the app does not offer it, whatever `ENABLE_RECEIPT_EXTRACT` says. |
| `OPENAI_BASE_URL`              | `https://api.openai.com/v1` | Any endpoint that supports chat completions with strict JSON schemas and image input (a gateway, or a local server).     |
| `OPENAI_MODEL_RECEIPT_EXTRACT` | `gpt-5-nano`                | The vision model that reads receipts.                                                                                    |

The route is limited to 10 requests per 10 minutes per IP (see [hardening](hardening.md)). The
answer is only ever a draft: the form opens filled in with the amount, title, date and category
for the person to check and change.

## Behind a proxy, and the admin UI

See [hardening](hardening.md) for what each of these protects.

| Variable                | Default                       | Effect                                                                                                                                           |
| ----------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TRUSTED_PROXY_HEADERS` | none                          | Header(s) carrying the client's IP, comma-separated (`X-Forwarded-For`, `X-Real-IP`, `CF-Connecting-IP`). Set only if the proxy overwrites them. |
| `FORCE_HSTS`            | off                           | Send `Strict-Transport-Security` for a year. Turn on when served over HTTPS.                                                                     |
| `CORS_ORIGINS`          | none (no cross-origin access) | Origins (comma-separated) that may call the API from another site. Read by `docker-entrypoint.sh`.                                               |
| `HIDE_ADMIN_CONTROLS`   | `true` in `compose.yml`       | Hides the collection editor in the admin UI. Schema changes belong in `migrations/`.                                                             |
| `LOGS_MAX_DAYS`         | `7`                           | Days to keep request logs (they contain IP addresses). A whole number above 0.                                                                   |

## Backups

Scheduled backups are PocketBase's own; see [hardening](hardening.md#backups) for restoring.

| Variable                     | Default            | Effect                                                                                    |
| ---------------------------- | ------------------ | ----------------------------------------------------------------------------------------- |
| `BACKUP_CRON`                | none (no schedule) | Cron expression, for example `0 3 * * *`.                                                 |
| `BACKUP_MAX_KEEP`            | stored setting     | How many backups to keep.                                                                 |
| `BACKUP_S3_BUCKET`           | none               | Turns on S3 storage for backups with this bucket; otherwise they go to `pb_data/backups`. |
| `BACKUP_S3_REGION`           | empty              | S3 region.                                                                                |
| `BACKUP_S3_ENDPOINT`         | empty              | Endpoint, for S3-compatible services.                                                     |
| `BACKUP_S3_ACCESS_KEY`       | empty              | Access key.                                                                               |
| `BACKUP_S3_SECRET`           | empty              | Secret.                                                                                   |
| `BACKUP_S3_FORCE_PATH_STYLE` | off                | Path-style addressing, for MinIO and similar.                                             |

/// <reference path="../pocketbase/pb_data/types.d.ts" />

// PocketBase's auth mails (verification, password reset, email change, new sign-in alert, OTP)
// render the collection's template, a content fragment (migration 1798600000_email_templates.js);
// these hooks put it in the shared layout with a plain-text part (bananasplit#148).
onMailerRecordVerificationSend((e) => require(`${__hooks}/lib/email.js`).layoutAuthMail(e));
onMailerRecordPasswordResetSend((e) => require(`${__hooks}/lib/email.js`).layoutAuthMail(e));
onMailerRecordEmailChangeSend((e) => require(`${__hooks}/lib/email.js`).layoutAuthMail(e));
onMailerRecordAuthAlertSend((e) => require(`${__hooks}/lib/email.js`).layoutAuthMail(e));
onMailerRecordOTPSend((e) => require(`${__hooks}/lib/email.js`).layoutAuthMail(e));

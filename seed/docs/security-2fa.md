# Security and Two-Factor Authentication

Acme Cloud protects accounts with password authentication and optional two-factor authentication. Two-factor authentication (2FA) uses time-based one-time passwords (TOTP) from an authenticator app such as Google Authenticator, 1Password, or Authy. Acme Cloud does not send one-time codes by SMS or email.

Workspace owners and administrators must enable 2FA before inviting members. Business and Enterprise owners can require 2FA for every member from **Workspace Settings → Security**. Members who have not enrolled are prompted to set up an authenticator app the next time they sign in.

When you enroll, Acme Cloud displays 10 single-use recovery codes. Store the recovery codes in a password manager or printed safe. If you lose your authenticator device, use one recovery code to sign in and then enroll a new device. Generating a new set of recovery codes immediately invalidates all previous recovery codes.

Inactive web sessions expire after 14 days. Signing out of a session revokes it immediately, and administrators can revoke all sessions for a member from Workspace Settings. API keys are separate credentials: they are shown once at creation, stored only as a hash, can be revoked at any time from the MCP Keys page, and do not bypass 2FA for web sign-in.

All traffic to the Acme Cloud console and API is encrypted with TLS 1.2 or newer. Passwords must be at least 12 characters long and are stored using a memory-hard password hash. Acme Cloud never asks for your password or a one-time code by email or phone.

Report a suspected vulnerability to `security@acmecloud.example`. The security team acknowledges reports within 1 business day and asks that you do not publicly disclose the issue until it has been investigated and resolved.

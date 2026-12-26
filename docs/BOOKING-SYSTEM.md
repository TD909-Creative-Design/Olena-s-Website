# Booking system: data model, migration and rollback

## Data model

All data lives in the SQLite database at `DATABASE_PATH`.

| Table / column | Purpose |
| --- | --- |
| `bookings.duration` | Treatment minutes, stored when the appointment is made (existing). |
| `bookings.buffer` | Preparation minutes after the treatment, stored when the appointment is made (existing column, formerly "cleanup"). |
| `bookings.source` | **New.** `online` (website) or `manual` (entered by Olena). Empty for appointments made before this change. |
| `treatment_settings` | **New.** One row per treatment: `service_id`, `duration`, `preparation`, `method` (`online` / `whatsapp`), `updated_at`. Changed in the planner under Treatment settings. |
| `service_buffers` | Former cleanup minutes per treatment. Kept unchanged and still read for treatments without a `treatment_settings` row. |
| `settings.treatment_settings_v1` | Marks that the one-time migration has run. |

If Olena had set a cleanup time (`service_buffers`) that differs from the approved preparation time, the migration logs it and the planner shows the earlier value under that treatment ("Earlier cleanup time"), so she can compare and adjust.

A treatment's effective settings come from its `treatment_settings` row. Without a row, it keeps its previous behaviour: WhatsApp request, the earlier cleanup time (the `service_buffers` override, or 5 minutes for brows and lashes and 15 for other treatments), and the planner marks it **Needs review**. Names, descriptions and prices stay in `services.json`. When Olena changes a duration, the website shows "<duration> min" instead of the original label.

## Availability

An appointment reserves `start + duration + preparation`. Start times are on Tuesday, Thursday and Saturday from 10:00 to 19:00 (Europe/Amsterdam): every 30 minutes (on the hour and half hour) for online booking, every 15 minutes for appointments Olena enters, and the reserved period must end by 21:00. A start time is free when its reserved period does not overlap any other non-cancelled appointment. Online bookings also avoid blocked hours and run from today up to and including the same date two calendar months later in Europe/Amsterdam, clamped to the last day of a shorter month (`horizon.js`; the availability API returns it as `lastDay`, and the booking check and the planner's blocking list use the same value); Olena can add appointments up to a year ahead, also in blocked time. Bookings are written in a single SQLite transaction (`BEGIN IMMEDIATE`) that re-checks availability. A unique index on start time stops simultaneous double bookings. Rescheduling keeps the appointment's stored duration and preparation.

## Migration (runs automatically at startup)

1. If the migration has not run yet and the database already holds appointments or cleanup settings, it is copied to `<DATABASE_PATH>.backup-<YYYY-MM-DD>-before-treatment-settings` with `VACUUM INTO`, before any table changes. An existing backup file is never overwritten.
2. The `treatment_settings` table and the `bookings.source` column are added.
3. For every treatment whose duration is in the approved table, a row with the approved preparation time and method is inserted with `INSERT OR IGNORE`, so rows Olena has already saved are never overwritten and no duplicates arise.
4. `settings.treatment_settings_v1` is recorded; restarts skip steps 1 and 3.

Existing appointments, their reserved times and client details are not changed. The migration is repeatable: removing the marker and restarting only inserts rows that are missing.

The backup holds client names and phone numbers. Delete it after the new version has been checked (File Manager, next to the database file), because the automatic 12-month clean-up does not cover it.

## Rollback

- **Code:** revert the merge commit on `main` (or redeploy the previous commit in Hostinger). The previous version ignores `treatment_settings` and `bookings.source` and keeps working with `service_buffers`, so no database change is needed.
- **Data, only if needed:** stop the app, replace the database file with the backup made in step 1, and start the previous version. Appointments made after the migration are not in that backup; export or note them first.

## Notifications

Every successful online booking sends one e-mail to `NOTIFY_EMAIL_TO` (`notifications.js`): treatment, date, start and end time with preparation, the client's name and phone number, the booking number and a link to the planner day. It is sent in the background after the booking is saved; a mail failure never undoes or delays the booking. Delivery is tried three times (after 5 and 10 seconds) and failures are logged with only an error code, never client details or the password. WhatsApp requests, refused bookings and appointments Olena enters herself send no mail. The client still gets no e-mail or SMS; the confirmation on screen is their record.

The SMTP client has no dependencies. It always encrypts (TLS on port 465, otherwise STARTTLS, which it requires), checks the server certificate and logs in with AUTH PLAIN or LOGIN. The planner shows the (partly hidden) recipient and has a button for a test mail.

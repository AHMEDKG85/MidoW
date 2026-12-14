MIDO OPTICS — Firestore rules patch

What was fixed
--------------
The isValidTrack() rule required source, createdAtMs, and updatedAtMs, but
those fields are not part of the browser client's track document payload and
were also excluded by the function's hasOnly() allow-list. This made the
client's atomic customer + track batch fail validation.

The patch removes those contradictory requirements. It does NOT make the
database public: customer and tracking writes remain authenticated,
email-verified, and owner-scoped, and public tracking remains single-document
get-only by token.

Important deployment note
-------------------------
The supplied app's firebase-applet-config.json points to project
 gen-lang-client-0555694047 / database ai-studio-2494effb-5355-46f6-bd99-9216ce4bfe73.
The live diagnostic supplied separately reports project mythic-math-hlvvl and
a different database ID. Do NOT deploy these rules until you confirm the
actual project/database used by the live app. Firestore rules are deployed
per Firebase project/database, and this ZIP does not contain credentials to
publish them remotely.

How to deploy after confirming the target
-----------------------------------------
1. Open Firebase Console for the exact project used by the live app.
2. Open Firestore Database > Rules for the exact database ID.
3. Replace the rules with firestore.rules from this package and publish.
4. Reload the app and retry sync. Keep the two pending customer records until
   a successful sync is confirmed.

Security note
-------------
Do not replace the rules with allow write: if true. This patch retains the
owner checks and validation rules already present in the project.

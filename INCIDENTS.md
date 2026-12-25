# Incident Analysis and Fixes

## Problem 1: Late-Night Leads Missing from Daily Digest

**Root Cause:**
The digest date window used local date parsing, which could produce incorrect date boundaries when the server timezone differed from IST.

**Fix:**
Updated the digest window to calculate yesterday's date and use explicit IST (`+05:30`) boundaries.

**Regression Test:**
`daily digest includes morning and late-night leads from yesterday`

The test verifies that leads created during the morning and late night are included in the correct daily digest.

## Problem 2: Leads-Today Counter Resetting on Live Site

**Root Cause:**
The dashboard counter was maintained in process memory. It could reset when the server restarted or when requests reached different server instances.

**Fix:**
Changed the dashboard statistics endpoint to calculate today's lead count directly from the database using IST date boundaries.

**Regression Test:**
`dashboard stats count today leads from database`

The test verifies that the dashboard count is calculated from database records.

## Problem 3: Slow Leads List

**Root Cause:**
The leads endpoint performed additional database queries for each lead to retrieve owner names and note counts. This caused the N+1 query problem.

**Fix:**
Replaced the repeated queries with a single SQL query using LEFT JOIN, COUNT, and GROUP BY.

**Regression Test:**
`leads list uses a fixed number of database queries`

The test verifies that the endpoint uses a fixed number of database queries even when multiple leads are returned.

## Problem 4: Managers Seeing Leads from Other Teams

**Root Cause:**
The access-control logic did not correctly restrict managers to leads belonging to their own team.

**Fix:**
Updated the lead scope logic so managers can only access leads belonging to their assigned team. Admins retain access to all leads.

**Regression Test:**
`sales manager can only see sales team leads`

The test verifies that a sales manager cannot access Accounts team leads.

## Problem 5: Notes Appearing Empty After Migration

**Root Cause:**
The migration copied old note values only when the new `content` column was NOT NULL. Newly added columns contain NULL values for existing rows, so the old notes were not copied.

**Fix:**
Changed the migration condition to copy old `body` values when `content IS NULL`.

**Regression Test:**
`notes migration copies old body values into content`

The test verifies that existing note content is preserved during migration.

## Problem 6: Duplicate Leads and Thank-You Emails

**Root Cause:**
Repeated submissions were not protected by a unique submission identifier, allowing duplicate lead records and repeated thank-you emails.

**Fix:**
Added a unique partial index on `submission_id` and updated the lead creation endpoint to ignore duplicate submissions. The endpoint returns the existing lead ID and sends the thank-you email only for a newly created lead.

**Regression Test:**
`duplicate lead submission creates one lead and sends one thank-you email`

The test verifies that repeated submissions with the same submission ID create one lead and send only one thank-you email.

---

## Test Results

All six regression tests pass.

Command:

`npm test`

Result: 6 passed, 0 failed.
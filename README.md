# DemoMed Patient Risk Scoring

A TypeScript/Node.js command-line tool for the Ksense Healthcare API assessment. It fetches every patient from the DemoMed Healthcare API, scores each one for clinical risk, and produces three alert lists:

- high-risk patients
- fever patients
- patients with data-quality issues

It then submits those lists, but only after a person has reviewed them.

The API is unreliable on purpose: it rate-limits, returns 500/503 errors, switches response formats, and sends malformed values. Most of the engineering here goes into handling that safely and proving that it works.

## Quick start

Requires **Node.js 20.12+**. It was developed on Node 26, and CI runs on Node 22 and 24.

```bash
npm install
cp .env.example .env            # then put your key in .env (KSENSE_API_KEY=...)

npm run check                   # typecheck + ESLint + Prettier check + full test suite (no network)
npm run lint                    # ESLint only
npm run format                  # apply Prettier formatting
npm run analyze                 # fetch + score; prints a per-patient report, writes output/submission.json
npm run submit                  # DRY RUN: shows exactly what would be submitted (no API key needed)
npm run submit -- --confirm     # actually submits output/submission.json (uses one attempt)
npm run submit -- --confirm --force   # submit again although an earlier attempt is on record
```

`analyze` makes GET requests only. It deletes any old `output/submission.json` before it starts, so a failed or incomplete run can never leave stale results behind. Submitting is a separate step that needs `--confirm`, and it sends **the exact file that `analyze` wrote**. Nothing is re-fetched, so what you reviewed is what gets submitted. Every attempt is recorded in `output/submission-result-<timestamp>.json`, written _before_ the request is sent and updated with the response (or the error) afterwards.

### Configuration

All settings come from environment variables. A `.env` file is loaded if present, and real environment variables take precedence over it.

| Variable             | Default                                 | Notes                                                                    |
| -------------------- | --------------------------------------- | ------------------------------------------------------------------------ |
| `KSENSE_API_KEY`     | _(required)_                            | Sent as the `x-api-key` header. Never logged or committed.               |
| `KSENSE_BASE_URL`    | `https://assessment.ksensetech.com/api` | Must be https:// (http:// only for localhost), with no `?` or `#`.       |
| `KSENSE_PAGE_SIZE`   | `20`                                    | 1–20 (the API maximum). Larger pages mean fewer requests and fewer 429s. |
| `KSENSE_TIMEOUT_MS`  | `10000`                                 | Per-attempt timeout. Covers both connecting and reading the body.        |
| `KSENSE_MAX_RETRIES` | `6`                                     | Retries after the first attempt.                                         |

## Project structure

```
src/
  core/              pure logic: no I/O, fully unit-tested
    vitals.ts            parse/validate raw BP, temperature, age -> Parsed<T> (never throws)
    riskScoring.ts       the scoring rules and thresholds
    patientRecord.ts     reads a usable patient_id from a raw record
    patientAssessment.ts raw record -> scored assessment + data-quality issues
    alerts.ts            assessments -> the three alert lists (sorted, de-duplicated)
  http/
    httpClient.ts        auth, timeouts, retry loop, error classification
    retryPolicy.ts       backoff with jitter, server retry hints, retryable statuses
    errors.ts            ApiError, MalformedResponseError
  api/
    patientsPage.ts      normalises the different /patients response formats
    patientsApi.ts       pagination loop, de-duplication, completeness check; owns MAX_PAGE_SIZE
    assessmentApi.ts     POST /submit-assessment
  utils/
    isPlainObject.ts     shared "is this a JSON object?" check
  commands/
    analyze.ts           `npm run analyze`: removes the old payload, runs the pipeline, writes output files
    submit.ts            `npm run submit`: dry run by default; --confirm sends, --force allows a second attempt
    createClient.ts      builds the HttpClient from the config
  pipeline.ts        fetch -> assess -> alerts
  outputFiles.ts     paths and reading/writing of files in output/
  report.ts          console report formatting
  config.ts          env var loading and validation
  cli.ts             entry point: picks the command, loads .env, maps errors to exit codes
tests/
  unit/              scoring boundaries, parsers, retry policy, page parsing, config
  integration/       HTTP client, pagination, submission, the real CLI, and end-to-end runs against a fake API
  fixtures/          the real dataset captured from the live API
```

Dependencies only point inward: `core` imports nothing from `http` or `api` (only the shared `utils` helper), so the scoring rules can be tested without any HTTP. `config.ts` and `utils/` import nothing from the project, and there are no circular imports.

## Design decisions

### Scoring

The rules are implemented exactly as specified. Each band is written as a lower-bound threshold (`>= 99.6`), not a closed range. That leaves no gaps for fractional values the spec doesn't cover: 99.55°F scores 0 and 100.95°F scores 1.

Blood pressure stages systolic and diastolic separately and takes the higher stage. This is equivalent to the spec's AND/OR wording. For example, 125/85 is Stage 1, because diastolic has no "elevated" band.

### What counts as invalid

Invalid values score 0 and put the patient on the data-quality list:

| Field            | Valid                                                        | Invalid (seen live, or from the spec)                                         |
| ---------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `blood_pressure` | `"S/D"` with both parts positive numbers, whitespace allowed | `"150/"`, `"/95"`, `"N/A"`, `"INVALID_BP_FORMAT"`, field absent, `null`, `""` |
| `temperature`    | JSON number, or a strictly numeric string such as `"99.6"`   | `"TEMP_ERROR"`, `"invalid"`, `null`, `""`, `NaN`                              |
| `age`            | non-negative JSON number or strictly numeric string          | `"fifty-three"`, `"unknown"`, `null`, `""`, negative numbers                  |

- Numeric strings are accepted because they are numeric. None appear in the live data, so this choice doesn't affect the result.
- JavaScript's loose coercion is deliberately avoided: `Number("")`, `Number(null)` and `Number([])` are all `0`, which would silently turn missing data into a valid "normal" reading.
- No plausibility ranges were added beyond what the spec defines. A BP of 88/55 is unusual but valid.

### Records without a `patient_id`

These can't appear in any list. They are reported as _rejected_ in the logs and the report rather than dropped silently. Only the record's position, the reason and its field names are kept, never its values, so patient data does not leak into logs or `analysis.json`. They also make the fetch count as incomplete (see below). None occur in the live data.

### API reliability

What I found by probing the live API before designing the client (see _How I verified this_):

| Real-world behavior                                                                                                            | Handling                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **429** with `{"retry_after": 28}` in the **JSON body** and no `Retry-After` header                                            | The server's full hint is honored, plus a 250 ms margin. A hint over 60 s fails with a clear error instead of retrying early. The standard `Retry-After` header is also supported. |
| **500/502/503/504**, network errors, timeouts                                                                                  | Exponential backoff with jitter (500 ms doubling, 15 s cap), up to 6 retries                                                                                                       |
| 200 with a body that isn't JSON or has no patient array                                                                        | Treated as transient and retried                                                                                                                                                   |
| **Two response formats, chosen at random**: `{data, pagination}` or `{patients, count, total_records, current_page, per_page}` | Normalized into one internal `PatientsPage`                                                                                                                                        |
| 401 / 400 / other 4xx                                                                                                          | Not retried; reported immediately with the response body                                                                                                                           |

Pagination always stops on an empty page. Otherwise it reads the signals conservatively: if `totalPages` (derived from `total_records / per_page` in the flat format) says more pages remain, it keeps going even when `hasNext` says no; then `hasNext`; then "this page wasn't full". Stopping early silently loses patients, while one extra request costs nothing. A `maxPages` guard prevents an endless loop. Patients are de-duplicated by `patient_id`.

A fetch only counts as **complete** when the API reported a total, every record had a usable `patient_id`, and the number of _distinct_ patient IDs equals that total. A record without an ID can't be de-duplicated, so it could hide a missing patient. If any of these checks fails, `analyze` explains why, exits non-zero and **does not write `submission.json`**.

### Submissions are never retried blindly

Each submission uses up one of three attempts. A 500, a 503 or a timeout on the POST is ambiguous, because the server may already have recorded the submission. So the submit request runs in `rate-limit-only` mode: only a 429, which explicitly means "not processed", is retried. Anything else is reported to the operator, who can decide what to do.

Two more guards protect the attempts. The attempt record is written before the request goes out, so even a timeout leaves a trace marked `failed` with the error. And `--confirm` refuses to run while an earlier attempt is on record, unless `--force` is added.

## How I verified this

**1. Probed the real API before writing the client.** A throwaway script fetched every page at page sizes 5 and 20, four separate times, and logged every status code, header and body. That run surfaced several things the spec doesn't mention:

- 47 patients, not about 50 (DEMO011 doesn't exist)
- the alternate `patients`/`total_records` response format
- 429 bursts lasting about 30 s, with the retry hint in the body rather than a header
- DEMO036 has no `blood_pressure` field at all

I compared all four runs record by record and found 0 differences. The data is stable and only the response _format_ varies, which made a captured fixture valid test data.

**2. Checked the answers against an independent result.** `tests/integration/endToEnd.test.ts` compares the output with a hard-coded answer key (with the reason for each data-quality ID written next to it), not with the code's own earlier output. I also scored all 47 captured patients with a separate throwaway script, written only from the brief's rules and sharing no code with the project. All three lists matched exactly: 20 high-risk, 9 fever, 8 data-quality. Those counts also match the "correct" totals in the example submission response in the assessment brief, and the real submission later confirmed them (see 6).

**3. Automated tests (214).**

- Every scoring boundary, on both sides: 119/120, 129/130, 139/140 systolic; 79/80, 89/90 diastolic; 99.5/99.6 and 100.9/101.0 °F; 39/40 and 65/66 years. Values in the gaps between published bands (99.55, 100.95, 65.5) are also covered.
- Systolic and diastolic in different stages, including 128/80, which is Stage 1 and _not_ Elevated.
- Every invalid example from the spec plus the live ones. Each must score 0 for its category _and_ be flagged as a data-quality issue, while the patient's valid categories still score.
- The HTTP client against a fake `fetch`: 429 honoring `retry_after`, 500/503 backoff, network errors, timeouts, non-JSON 200s, wrong-shape 200s, giving up after the retry limit, no retry on 401, and the API key never appearing in error messages.
- Retry hints over the 60 s limit fail clearly after one call instead of retrying early.
- Pagination: mixed formats within one run, no metadata at all, a total that's an exact multiple of the page size, duplicates across pages, a count mismatch, a wrong `hasNext: false` mid-run, no reported total, and id-less records that would otherwise hide a missing patient.
- End to end: the real dataset served by a fake API that injects 429, 500, 503 and a malformed 200 and switches formats, at page sizes 5 and 20.
- The real CLI, run as a child process in a temporary folder: usage text, a dry run without an API key, a `submission.json` saved with a byte-order mark, a corrupt `submission.json`, a successful submission (checking that exactly the three lists are sent, even if the file has extra keys), a blocked second submission, a failed attempt being recorded, and an old `submission.json` removed when a new run is incomplete. The only HTTP these tests use is a local server they start themselves.

**4. Mutation-tested the tests.** Tests passing proves little unless they can fail. A small script planted bugs one at a time in a separate copy of the project, ran the full suite against each, and restored the file afterwards. The 16 original bugs:

- off-by-one errors on all 9 thresholds (systolic 120/130/140, diastolic 80/90, temperature 99.6/101.0, age 40/65)
- `min` instead of `max` for BP stages
- `>` instead of `>=` for high risk
- loose number coercion (accepting any string `Number()` can parse)
- retrying 5xx on the POST
- ignoring `retry_after` in the 429 body
- dropping the empty-page stop
- recognizing only the `data` key

It also undid each of the 11 fixes from the code review, one at a time: keeping an old `submission.json`, treating a missing total as complete, skipping the attempt record, allowing a second submission without `--force`, retrying before a long `retry_after`, letting `hasNext` override `totalPages`, requiring the API key before checking the command, accepting empty IDs, accepting a base URL with a query string, keeping raw rejected records, and counting raw records instead of distinct patient IDs.

**27/27 were caught**, each by at least one failing test. One planted bug first came back as "missed". On inspection, the edit hadn't actually recreated the old behaviour, because a second check in the code still flagged the fetch. Planting the real old behaviour made the expected test fail.

**5. Checked by hand:**

- `npm run analyze` against the live API, reviewing every row of the per-patient report
- `npm run submit` without `--confirm`, confirming that nothing was sent
- that `.env` values do not override real environment variables
- `git status`, confirming that `.env`, `output/` and `node_modules/` are ignored

**6. Submission result.** First submitted on 2026-12-21 (attempt 1 of 3), after reviewing the dry run:

| List                | Correct | Submitted | Score   |
| ------------------- | ------- | --------- | ------- |
| High-risk patients  | 20      | 20        | 50 / 50 |
| Fever patients      | 9       | 9         | 25 / 25 |
| Data quality issues | 8       | 8         | 25 / 25 |

**Score: 100% (PASS)**, with no issues in the feedback.

On 2026-12-22, after the later code-review fixes, I ran `analyze` against the live API again and submitted a second time (attempt 2 of 3, using `--confirm --force`) to confirm that the final code still produces the same answer. The payload was identical, and the score was again **100% (PASS)**: 20/20, 9/9 and 8/8, with no issues. The last attempt was not used.

**What I'd test next with more time:**

- Property-based tests (fast-check) for the BP parser and scoring monotonicity.
- A soak test against the live API to measure how often each failure mode really happens, and to tune the retry budget.
- A test that the per-attempt timeout really aborts a slow response body, using a real local HTTP server instead of a fake `fetch`.
- Ask the API owners whether numeric strings like `"99.6"` should count as valid or as a data-quality issue. The current choice is documented, but it's an assumption.

## AI usage

**Tool:** Claude Code (Anthropic's coding agent, Claude Opus 5.5), used in VS Code as a pair programmer. I set the requirements and the engineering standards. Claude helped probe the API, propose the structure, write the code and tests, and draft this README. I reviewed the results against the raw API data and the assessment spec.

**What the AI got wrong or I had to change, and how I noticed:**

- **The rate-limit design was based on the spec, not on the API.** The first plan for 429s was the standard `Retry-After` header plus blind exponential backoff. The probe logs showed the header was always `null`, while each 429 _body_ carried `"retry_after": 28` (then 26, 23, ...). Backing off blindly would either hammer the API or wait longer than needed. The client now reads the body hint first. There is a test for this, and the mutation run confirms that removing it fails a test.
- **A type workaround was reverted.** To satisfy `exactOptionalPropertyTypes`, Claude first added a generic `compact()` helper that stripped `undefined` keys using a type cast. `tsc` rejected it, and the cast hid what was really going on. Declaring the optional fields as `?: T | undefined` was simpler and honest, so the helper was deleted.
- **The spec's numbers were wrong for this dataset.** It says about 50 patients over about 10 pages. The real API has 47 patients, and with `limit=20`, 3 pages. Hard-coding either number would have been a bug. Pagination is driven by the response, and a completeness check blocks submission if the counts disagree.

All tests passing on the first run wasn't taken as proof. The mutation testing in step 4 is how I checked that the tests can actually fail.

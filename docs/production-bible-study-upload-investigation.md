# Production Bible Study PDF Upload Investigation

## Scope and safety

This report covers the production Bible Study import inspected at the user's request. The user had already uploaded the PDF before I inspected the review page. I did not choose or submit a file, save the review, accept or reject the import, create a series, delete media, change permissions, run a production query, or deploy. The existing production import remains pending review.

The user subsequently asked for backend corrections. The parser and API-contract changes described below are local worktree changes only; they have not been deployed.

## A. Environment

- **Frontend:** `https://asf-futa-digittal-platform-frontend.vercel.app`
- **Backend API:** `https://asf-digital-platform-backend.onrender.com`
- **Authenticated context:** Publicity Coordinator. No account identifiers or credentials are included here.
- **Actual route:** `/admin/bible-study`
- **Page title:** ASF Digital Platform - Anglican Students' Fellowship
- **Workspace heading:** Bible Study Outlines & Curriculum

The page contains the PDF upload panel, persistent-import review, document metadata/front matter, lesson editors, parser-alias controls, series management, and member Bible Study navigation. The review view had controls labelled **Reject Import**, **Save Review Draft**, and **Accept & Create Draft Series (11 Lessons)**. None was activated.

## B. Reproduction and observed behavior

1. The user had already uploaded `truimphant believeer.pdf`; I inspected the authenticated review page without interacting with the file picker or review actions.
2. The page showed one `pending review` import, 11 detected lessons, 26 processed pages, and the 2026/2027 session. The upload selector was empty in the inspected state.
3. The review summary said the import record was saved and the PDF archived in Cloudinary, with `uploadToNeon: false` until acceptance.
4. The metadata panel showed one main theme, six sub-theme entries (case/punctuation duplicates), two signatories, and separate Foreword, Preface, and Introductory Study sections.
5. The introductory study covers pages 5–6 but was not counted among the 11 lessons. The accept button likewise offered to create an 11-lesson series.
6. Local extraction of the matching PDF reproduced the theme/sub-theme and prayer-point issues. It also missed an Aim field where the PDF text places the Aim label on the same extracted line as a scripture reference.

**Expected:** one reviewed lesson sequence including the introductory study as lesson 1, distinct normalized sub-themes, a single series-level theme, accurate section fields, and review controls that do not treat ordinary “Prayer” prose as prayer points.

**Actual:** upload and preview persistence succeeded, but the extracted review data and lesson count did not match that expected contract. The failure point is extraction/review accuracy, not a confirmed upload transport failure.

## C. Browser and API evidence

The browser's retained Resource Timing entries and page state provided the following sanitized evidence. Cross-origin timing data does not expose request bodies, headers, cookies, or response bodies.

| Request | Observed result | Duration | Notes |
|---|---:|---:|---|
| `/api/bible-study/upload-outline` | 200 | 18,331 ms | Resource Timing recorded the successful endpoint response. The endpoint is POST-only in the backend route; the timing entry itself does not expose the HTTP method or multipart body. |
| `GET /api/bible-study/imports` | 200 | about 2,034 ms | Import listing was readable. Multiple page refreshes generated additional successful entries with different durations. |
| `GET /api/bible-study/imports/:id` | 200 | about 897 ms | Sanitized detail showed `pending_review`, archived source PDF, and preview-only persistence. The import ID and archive URL are intentionally omitted. |
| `GET /api/bible/books` | 200 | about 2,317 ms | Canonical Bible-book endpoint returned successfully. |
| `GET /api/academic-sessions` | 403 | about 1,751 ms | This role lacks the `academic.rollover` permission required by this endpoint; not an upload failure. |
| `GET /api/academic-sessions/active` | 200 | about 1,683 ms | The role-accessible active-session endpoint succeeded. |
| `GET /api/media/placements/public.bible-study.theme` | 404 | about 2,558 ms | Response warning: `MEDIA_PLACEMENT_NOT_FOUND`; unrelated to PDF persistence. |
| `GET /api/bible-study/current` | 404 | about 1,171 ms | No current study was available at that route during the captured page load; unrelated to the pending import. |

- No upload request body, multipart boundary, explicit `Content-Type`, cookie value, upload response body, or request-specific backend error code was captured. The frontend source is not present in this backend repository, so those client implementation details cannot be verified here.
- The backend route expects multipart field `file`; the frontend must let the browser set the multipart `Content-Type` boundary. The backend accepts only PDF MIME/extension, limits uploads to 10 MB and 50 pages, and requires authentication plus the Publicity Coordinator office.
- No CORS failure was observed for the successful upload or import GETs. No upload-specific JavaScript exception was captured. The page's console did show generic 403/404 resource errors and the missing optional media-placement warning. An earlier capture also reported a Vercel Bible-reference overlay asset connection reset; it was not tied to the upload request and was not reproduced in the latest page snapshot.
- A request to `/api/holy-eucharist/availability` was aborted during page activity. It is unrelated to Bible Study imports.
- The 18.3-second request duration shows why a normal short API timeout or missing processing feedback could be confusing, but the upload-progress UI and configured client timeout were not observable from this capture.
- No screenshot is attached because the review page exposes full source-document content; this report records sanitized structure and status instead.

## D. Root-cause classification

| Finding | Classification | Evidence and certainty |
|---|---|---|
| The production upload completed and produced a persistent pending-review record with an archived PDF. | Backend API / Cloudinary storage | Confirmed by the 200 resource entry and the authenticated review page. |
| Introductory Study is separate from the lesson array, so the review and accept action count only 11 lessons. | Backend API / frontend integration | Confirmed by the live page and reproduced by the local extractor. |
| Sub-theme variants are treated as distinct strings; the live review showed six entries instead of three normalized themes. | Backend API | Confirmed by the live review and local PDF extraction. |
| Document-wide theme text leaks into some per-lesson theme fields. | Backend API / frontend integration | Reproduced by local extraction and visible in the review data. |
| The upload alias map treats bare `Prayer` as `Prayer Points`, creating false prayer-point content. | Backend API | Confirmed in the local controller alias map and reproduced from the source PDF. |
| One Aim label was not detected because PDF text extraction placed it after a scripture reference on the same line. | Backend API | Confirmed by local PDF extraction; corrected locally and covered by the fixture test. |
| Some Bible references were marked unrecognized, including common abbreviations/variants; the scanner also did not support Unicode dash ranges. | Backend API / deployment-data hypothesis | The live stored preview showed unrecognized variants and the local scanner had the gaps. Whether production alias rows were missing when that import was created is unconfirmed. |
| The frontend requests `/api/academic-sessions` for this role and receives 403, while `/active` succeeds. | Frontend/API integration / permissions | Confirmed. This is an unrelated permission mismatch, not a cause of the successful upload. |
| The optional Bible Study theme media placement returns 404. | Deployment/data configuration | Confirmed warning; no evidence it blocks import review or archive. |
| Upload progress display, multipart headers, credentials configuration, and timeout value. | Frontend/API integration | Unverified: frontend source and the original request headers/body were unavailable. |
| Render-side parser logs and the exact deployed backend commit. | Deployment/environment | Unverified: Render logs were not accessed. |

No evidence indicates a production database schema failure or Cloudinary upload failure for this import. No permanent lesson or series rows were created because acceptance was not performed; the import's preview-only lifecycle is functioning as designed.

## E. Corrections and handoff

### Backend changes made locally

- [pdfOutlineExtractor.ts](../src/utils/pdfOutlineExtractor.ts): normalize/deduplicate sub-themes, omit document-wide theme from lesson theme fields, insert the introductory study as lesson 1 with its page provenance and structured references, expose references for Foreword/Preface/Introductory Study, and split an inline Aim label following a scripture reference.
- [bibleStudy.controller.ts](../src/modules/bible-study/bibleStudy.controller.ts) and [outlineAliasesSeed.ts](../src/db/seeds/outlineAliasesSeed.ts): remove bare `Prayer` as an alias for prayer points; only explicit “Prayer Points” headings map to that field.
- [scriptureRefScanner.ts](../src/utils/scriptureRefScanner.ts) and [bibleBookAliases.config.ts](../src/config/bibleBookAliases.config.ts): support Unicode verse-range dashes, avoid treating a numbered list marker such as `1.` as a book ordinal, and resolve common aliases/variants without requiring every alias row to exist in the database.
- [bibleBookAliases.repository.ts](../src/modules/bible-study/bibleBookAliases.repository.ts): use canonical database book rows as a safe fallback for configured aliases. No seed or database command was run.
- [bibleStudy.validation.ts](../src/modules/bible-study/bibleStudy.validation.ts), [bibleStudy.service.ts](../src/modules/bible-study/bibleStudy.service.ts), and [bibleStudy.repository.ts](../src/modules/bible-study/bibleStudy.repository.ts): allow a series-level theme to be inherited by lessons, while rejecting a request that provides neither a series theme nor a theme for every lesson.
- The extracted payload retains page provenance and signatory metadata for review; display suppression belongs in the frontend.

These are code-only changes. No Bible Study migration or production data update is required. They require a backend redeployment before affecting new uploads. The pending production import is not rewritten automatically and will still contain its original extracted data until a coordinator chooses to edit or re-upload it.

### Frontend corrections still needed

The frontend repository was not available here, so these changes are handoff items rather than implemented UI fixes:

1. Treat `studies[0]` as the introductory study (lesson 1); do not render `document.introductoryStudy` as a second lesson. After backend deployment, update the accept label/count to 12 lessons for this document.
2. Set the theme once at series level and omit repeated lesson-level `theme` values. Backend acceptance will inherit the series theme.
3. Render structured `scriptureReferences` as links in Foreword, Preface, Introductory Study, and lesson content using canonical book ID, chapter, and verse range. Preserve unrecognized references for manual correction rather than silently guessing.
4. Keep signatories and source-page ranges as review provenance, but do not display them as part of the member-facing study text.
5. Do not populate Prayer Points from a generic “Prayer” heading or prose. Existing pending data needs coordinator review; the backend change only affects new imports.
6. Show distinct upload and server-processing states, disable duplicate submission while processing, and use an upload timeout comfortably above the observed 18.3 seconds (for example 120 seconds, with a clear timeout error). Do not manually set multipart `Content-Type`.
7. Prefer `/api/academic-sessions/active` for this coordinator workflow instead of the permission-restricted `/api/academic-sessions` list, unless the UI is explicitly checking an academic-admin-only feature.
8. The missing `public.bible-study.theme` media placement should be seeded/configured only if that optional theme artwork is intended.

### Verification

- Passed: `npx vitest run tests/bibleStudy.validation.test.ts tests/scriptureRefScanner.test.ts tests/pdfOutlineExtractor.test.ts` (11 tests).
- Passed: `npx tsc --noEmit`.
- Passed: `npm run build`.
- The import-lifecycle integration test could not complete because the dedicated `.env.test` database connection timed out. It left two disposable fixture users and three associated import records; after verifying the test database host differs from `.env`, I removed those test-only fixtures. No production SQL or production data change was performed.
- No production import acceptance/rejection, migration, deployment, environment change, or database write was performed for this investigation.

## F. Overall conclusion

**Partially working.** The PDF upload endpoint returned 200, the authenticated coordinator could read the persisted `pending_review` import, and the PDF was archived. The production import was not accepted, so no permanent studies or series were created. The workflow is not failing completely, but its extraction/review contract is inaccurate: it omits the introductory study from the lesson count, duplicates sub-themes, leaks the global theme into lesson fields, and creates false prayer points. The local backend corrections address those extraction and contract defects for future uploads; frontend integration changes and deployment are still required.

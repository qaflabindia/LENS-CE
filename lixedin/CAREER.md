# Private career tools

Sign in to LixedIn. Open **Career Constellation** at `/me/chakra` or **Infographic CV** at `/me/cv`. Each offering works independently. Both can read active private profile, education, employment, skills, publication and project records owned by the signed-in member. Neither publishes anything.

## Career Constellation

The sky is drawn in 3D from a hierarchy table built first: dated roles and qualifications in time order, the certifications, projects and publications held under each, and every skill filed under the record that names it in its own words, or else under the record with the closest subject. **Table** shows that table, with skills placed by subject in italics. Skills that fit nothing stand apart. A qualification or certification that no role or piece of work draws on is shown as a gem below the line.

The time line runs from the top left to the bottom right, with distance along it following real time (the years before the first role are drawn shorter; year marks show the scale). Each kind of record has its own body: a planet for a role, a sun for a qualification, a small world for a project and a moon for a certification (both circling the record that holds them), a sparkling star for a skill (larger the more roles it maps to by subject, whether or not the record names it; pointing at it shows those roles), a comet for a publication and a gem for unused study. Planets differ in surface and their size shows tenure. Asteroids are decoration that bends around the planets and suns under gravity.

Lines join what is connected: the next role, the path of study, what was held at the time, skills named in a record, skills of the same subject and accepted AI suggestions. Pointing at or selecting a body lights its lines, labels those between bodies and lists what each one means.

It opens with every record visible. Dragging the sky, or its scrollbars, slides it (right-drag or Shift-drag turns it); a sideways swipe does too. Up and down scrolling moves the page, and in full screen slides the sky. Moving the pointer along the line carries a glass plane with a fine grid to that month and lights what was current then: the role, study, projects and skills. Play sweeps the plane through the whole record. There is no slider. Four sky themes are offered and the choice is kept in the browser. Category filters and search brighten matching bodies and their links. Pinch or use the zoom buttons to fly closer. Full screen gives the whole display to the sky; the interface appears while the pointer is at the top or bottom edge, and the eye button or H keeps it open. Skills and records no role drew on sit off the line at their own year; undated ones sit level with today.

A skill appears during the time of the record it is filed under. This shows where the archive connects it and does not establish when the skill was acquired.

**Include career trajectory** extends the line by one to ten years. It is a fixed rule-based sketch, not a model or a promise: up to three next roles, three years apart, chosen from the seniority and subject of the latest role, and courses from [QAF Lab India](https://qli.org.in) chosen from the recorded experience, with skills taken from their syllabus headings. Predicted bodies are fainter, joined by dashed lines and marked as predictions; they are never saved to the archive or sent to a model. Selecting a predicted course opens its page. The course list in `ui/src/career/forecast.ts` was read from the site on 20 December 2026 and has to be updated by hand.

Solid lines indicate a name or skill found in the records. **Find AI links** sends excerpts for the selected record and eligible candidates to the displayed career model. Email addresses, web links and phone patterns are masked. Names and employers may remain. Large archives use a subset of candidates across categories. Dashed links are model suggestions. Expand **Why this link?** to check the explanation against a quote. A matching quote does not guarantee the reasoning is correct. Graph suggestions remain in page memory and disappear on reload.

The editable text below the graph supplies the analysis. Uploading a PDF changes the text without changing the archive or graph. Ideal Day starts with an illustrative schedule and enters the analysis only when selected.

Review the source, target, exclusions and intake before running a diagnostic. Each continuation needs a separate click. Market context uses supplied excerpts and source URLs with consent. No automatic market search runs. Treat model output as a draft. Review dates, claims, citations and length yourself.

Only analysis results, their input digest, stage number, profile identifier and creation time are persisted in the career report table. Reports can contain personal information. Recent saved stages opens the last twelve. Matching inputs and model can reuse a completed stage. Deleting saved analyses removes all saved stages for that account. Unsaved intake changes stay in browser memory until navigation.

## Infographic CV

Start from the archive or enter details manually. PDF text extraction runs in the browser for text PDFs up to 20 MB and 40 pages. An image-only scan needs pasted text. AI structuring is a separate manual action and replaces the current draft. Check dates, education, names, numbers and contact details before export.

An optional job description affects selection and ordering through literal term matching in the browser. Terms with no supporting evidence remain in the editor. The focus chart estimates relative emphasis using title matches, achievement mentions and skill mentions with weights of 3, 1 and 0.25. It does not measure work hours. The HTML embeds the chart renderer and a Latin Roboto font and references online font resources. The print action uses browser PDF printing. Draft edits are not stored after navigation.

### Reusable CV designs

Open **Design** and choose from ten templates. **Style** controls the palette, typography, header, sidebar, spacing, SVG artwork, depth, chart, timeline, portrait and skill labels. **Sections** reorders content and moves sections between groups. Single-column layouts print the main group first. Undo and redo keep up to 40 design states during editing.

Use **Brand** for a photo, logo, certifications and selected work. Enter credentials manually, one per line. Images up to 5 MB are converted to PNG in the browser with a maximum dimension of 720 pixels. Hiding identity removes the name, contact field, photo and logo from the rendered CV. Check remaining free text and project links for identifiers.

Use **Files** to save and import a version 1 JSON design up to 32 KB. Start with an exported file. Keep the five keys `version`, `name`, `style`, `main` and `side`. Use a name of 1–60 characters and six-digit hex values for ink and accent. Use the Style menu values for other settings. List each section exactly once across both arrays and keep at least one in main. The section IDs are profile, impact, experience, skills, technologies, focus, certifications, education and portfolio. Files exclude CV content, photos, logos and privacy preferences. Review the template name before sharing.

**AI design** starts from Aurum or edits the current style. Try “Choose a navy band, copper accent, raised prisms and a left sidebar. Lead with experience.” The model receives the instruction and style settings. It can change supported style values and promote a section to the top. Identical prompts against the same style and model reuse recent successful results within this editor session. No custom scripts, CSS or HTML are accepted.

## Local model

The optional `lixedin/docker-compose.career.yml` overlay targets a host Ollama instance with `gemma4:e2b` on the default local port. Include the overlay after the main Compose files. If the host restarts, start Ollama with `ollama serve` if needed. The overlay is for local development. Without the overlay the career service uses the standard LixedIn model settings if configured. The provider appears before generation. No AI requests run on page load.

## Audience loading

The protected overview excludes individual people. Search and filtering run against a short-lived server index keyed by the authenticated profile. The browser keeps up to six 25-person pages in memory. The server retains at most 64 indexes and 50,000 people for up to 90 seconds. A revision mismatch requires a refresh. Benchmarks run on demand. LinkedIn only receives analytics requests when the member chooses to load metrics.

## Skill judging with Claude

The Table view's "Judge skills with Claude" button asks LENS which roles each skill belongs to. Lixedin sends role
titles, companies, descriptions and skill names, with contact details masked, to
`POST /api/lix/public-sync/career-relevance`, signed with `LIXEDIN_SYNC_SECRET`. LENS calls Anthropic with the
`ANTHROPIC_API_KEY` in its vault and accepts no environment fallback. Verdicts are saved per profile and replace the
word rules until the roles or skills change. A member's own corrections (`career_reports` stage 10, keyed by skill name)
are applied on top; there is no screen for editing them yet, and clearing saved reports removes them.

Setup, from `server/`:

1. `npx tsx scripts/load-vault-key.ts <key file> anthropic`
2. `PORT=3100 LIXEDIN_SYNC_SECRET=<the value Lixedin uses> npx tsx src/index.ts`

Set `CAREER_RELEVANCE_URL` if LENS listens elsewhere.

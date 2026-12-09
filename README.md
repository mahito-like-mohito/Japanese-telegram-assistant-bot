# telegram japanese assistant bot

A Japanese teacher assistant for Telegram that creates assignments and receives homework and generates feedback and runs quizzes and reviews vocabulary , a five finger telegram bot for teachers
The bot runs on Telegram Serverless and the Mini App uses plain JavaScript and HTML and CSS

## a brief note

The main challenge I faced in this project was the system prompt The model hallucinated frequently so I had to revise the prompt multiple times to get better results, the prompt still needs further refinement when used with this specific model (Gemini 3.5 Flash Lite), the better model you use the better results you get
The project currently supports English and Persian If you want to use it in another language you will need to add your language to both the Mini App and private chat You will also need to translate and adapt the system prompt accordingly
The abstract is in Persian while the topic is in Japanese

This is the Telegram bot for this project
https://t.me/JapaneseAssistant_bot | @JapaneseAssistant_bot
DM me to request access You can find my Telegram ID in the bot's bio

## Main features

- Create assignments with start and end dates and an independent timezone for each group
- Send morning and noon and afternoon and evening reminders to students who have not submitted
- Review images and PDF files and Office documents with Gemini in this case(gemini-3.5-flash-lite)
- Generate a short Persian summary and a Japanese topic from the actual homework
- Create 5 choice quizzes across JLPT levels from N5 through N1
- Deliver homework to the teacher and return it for revision when needed
- Review vocabulary with spaced repetition and show student progress
- Support multiple groups and teachers with separate access for every group
- Provide Persian and English interfaces and light and dark themes in the Mini App

## Getting started from GitHub

You need Node 24 and npm and Git and CLI access to Telegram Serverless
Use the repository URL for the account that will host the project
```bash
git clone https://github.com/mahito-like-mohito/Japanese-telegram-assistant-bot.git
cd Japanese-telegram-assistant-bot
npm ci
npm test
npm run build
```

## Run and deploy

Enable Serverless in BotFather and obtain CLI Access
This token is different from the Bot API token so make sure you are using the right one
you have to login with the token you get from the CLI Access

```bash
npx tgcloud login
npm run deploy
npx tgcloud migrate
```

The deploy command publishes the code and Mini App while the migrate command applies the database schema
After deployment store the Mini App URL in `app_settings`
Initial settings use the numeric id of the global admin (your telegram numeric id)
```bash

npx tgcloud run endpoints/settings \
  '{"admin_ids":"numeric id","webapp_url":"https://app12.tgcloud.ai/"}' \
  --ctx '{ initData: { user: { id: your numeric id } } }'
```

Create an API key in AI Studio to access Gemini In this case gemini-3.5-flash-lite has a higher free tier quota but you can use a more capable model if you prefer A more capable model will generally produce better results when generating questions or performing OCR on the file
Set the Gemini key only through `endpoints/settings` with global admin access
The key remains in `app_settings` and is never sent to the browser or Mini App
## Environment files and secrets
The application does not read a local `.env` file
The `.env.example` file only documents this behavior and contains no secrets
Files named `.env` and `.env.*` are ignored and must never be committed
These settings belong in `app_settings`

- `admin_ids`
- `webapp_url`
- `gemini_api_key`
- `gemini_model`
- `auto_approve_threshold`
- `ai_timeout_seconds`
- `ai_max_retries`
- `vocab_auto_extract`
- `default_locale`
- `timezone`

Before every commit and push use `git status --short` and `git diff` to make sure no secret is included

## Project structure

- `tgcloud/handlers` receives messages and callbacks and membership events
- `tgcloud/endpoints` implements Mini App operations and admin tools
- `tgcloud/lib/services` contains assignment and quiz and upload and reminder and role logic
- `tgcloud/lib/repo` contains database queries and atomic data rules
- `tgcloud/lib/ai` contains prompts and schemas and the Gemini integration
- `tgcloud/schema.js` defines tables and indexes and deprecated state
- `webapp/static` contains the Mini App without a framework or bundler
- `tests-js` contains backend and frontend and end to end tests
- `tools/sdk-mock` provides the local SDK mock for tests without deployment

## Summary prompt system

The summary prompt in `tgcloud/lib/ai/prompts.js` requires valid JSON with `summary_fa` and `topic` for a short Persian summary and a Japanese topic

The schema in `tgcloud/lib/ai/schemas.js` rejects empty or invalid content while the original homework remains the authoritative source and the summary is used only for display and later guidance

## Quiz prompt system

`EXAM_PROMPT_TEMPLATE` treats the student file as the only authoritative learning source and uses the previous topic and summary only as hints

The model must not accept mistakes in the homework as correct or copy the exercise and every question uses a new sentence or situation around the same learning goal

### Levels and language

`LEVEL_GUIDE` sets vocabulary and grammar and reasoning depth while `LEVEL_FORMATS` limits question forms and a numbered plan limits repetition between neighbors

The selected level controls difficulty regardless of source difficulty and quizzes contain 3 or 5 or 10 questions with four options and one correct answer and plausible wrong options of the same type

Assessed content and options remain Japanese and short instructions use the interface language only when the level guide allows them

Questions at N2 and N1 are entirely Japanese while error explanations are Persian and Japanese words and examples and cues remain unchanged

### Validation and repair

JSON appearance alone is never enough and these rules apply

- The question count must match exactly with unique stems and four distinct options and an answer index from 0 through 3
- Options cannot contain Persian text but technical Latin terms are allowed
- Repeated option lists inside the stem are removed and empty or blank only stems are rejected
- Instructions and Japanese sentences are split onto separate lines when needed

`repairExamQuestions` keeps usable work when enough questions exist and removes invalid questions without discarding the whole quiz for a missing explanation or Persian gloss

Repair stops when the count is too low because new questions cannot be invented without the model and correct answer positions are then randomized with a balanced distribution

## Homework upload and delivery

Student files are limited to 5 MB and teacher attachments to 20 MB with 320 KiB chunks and legacy 480 KiB chunks plus a single request compatibility path

Chunks are temporary transfer data and never create public download links while the original file goes to Telegram and its receipt is stored before final submission changes

### Ownership and staged AI

`upload_id` identifies the exact upload and `pending_upload_id` reserves the submission slot with compare and swap behavior and `content_version` blocks old AI results from attaching to replacements

Stored receipts enable recovery without another delivery and file size or time is never used to join uploads

Files larger than 1 MB use these idempotent stages

- `chunk` stores transfer data and `complete` accepts and delivers the homework
- `ai_start` creates resumable state and `ai_chunk` supports older clients without resending bytes and `ai_upload` sends original bytes to Gemini
- `ai_generate` creates the summary and `ai_finalize` connects it to the review and caption
- `status` recovers lost responses and `ack` records that the result was seen
- `cancel` stops optional AI work without deleting accepted homework and `diagnostic` stores transport errors

Opening the Mini App resumes unfinished work and a failure after acceptance never causes a second delivery

## Review workflow

The student confirms the summary or replaces the file and can then take or skip the quiz

Skipping sends homework without a score while finishing adds the score to the teacher report caption

Teachers review per group and approve or return work for revision

Automatic approval needs a summary and every answer and a score reaching `auto_approve_threshold` with default `0.8` while a value above 1 disables it

## Roles and membership

- `member` receives and submits assignments and `admin` creates assignments and reviews homework and `owner` changes roles
- The global bot admin is a protected owner in every group they teach and the last owner and last teacher cannot be demoted
- Owner access applies only to its own group and never grants access elsewhere

Only `group_members` grants active access while `group_member_history` keeps periods without granting access and removing membership hides assignments in the bot and Mini App and reminders

Teachers receive no assignments of their own and are excluded from student progress and private reminders

### Deactivation and synchronization

A bot departure deactivates the group and cancels future reminders while return or setup restores only members removed by deactivation

`chat_member` is reliable only when the bot is a group admin and `sync` checks real Telegram state in bounded batches

Unclear errors never remove members and user not found is trusted only when the bot is an admin

Private `sync` checks deleted groups first and then members while time remains and a dead group can be erased only after sweep detection and a second confirmation

## Reminders and scheduling

Serverless has no durable cron or timer so due work runs from new messages and the `me` endpoint with a 45 second throttle and unique reminder keys and daily vocabulary markers

Reminder times use the group timezone and are stored as UTC while group announcements remain Persian and private reminders use each student locale

Only students who have not submitted and have not hidden the assignment receive private reminders and reminders older than 6 hours become failed and independent tick stages isolate failures

## Vocabulary and SM2

Suggested words are stored only after confirmation and again and hard and good and easy determine the next interval

Weak grades reset repetitions while good grades begin intervals of 1 day and 6 days and ease never falls below `1.3` and easy grades extend the interval

Daily reminders cover only due cards once per user local day

The Mini App shows 14 day activity and 30 day accuracy and new and learning and mastered stages and cards with intervals of at least 7 days count as mastered

## Student dashboard

The dashboard includes only the current teacher groups with 7 and 30 and 90 day ranges and shows submissions and approvals and returns and quiz scores and vocabulary reviews and last activity

Teachers and owners are excluded while names and usernames replace numeric Telegram ids and a group filter limits both data and access to that group

## Mini App

Plain ES modules are copied into `dist` with the root page at the root and other files in `dist/assets`

Only the newest detached render reaches the page and vocabulary inputs are not rebuilt during refreshes so focus and caret remain intact and scroll is remembered per tab

Network failures show cached data with a stale warning and retry and files open in Telegram without proxying bytes for preview

Theme and locale selection reads the user account then localStorage then Telegram then the default

## Data retention

- Sent or failed reminders expire after 30 days and vocabulary review history expires after 60 days while cards remain
- Abandoned conversation state expires after 7 days and old temporary uploads expire after 1 day unless AI recovery or delivery needs them
- Audit log entries expire after 90 days and membership history is retained

Foreign keys are disabled so dependent records are deleted explicitly in code

## Security

The platform verifies `initData` before endpoints and submission and file and quiz access requires ownership or active group membership

Invalid or foreign ids return 404 without exposing data existence and correct answers are sent only after the student answer is stored

Original files stay in Telegram while database chunks are temporary and the Gemini key never appears in source code or README or the Mini App

## Main commands

### Students in private chat

- `/start` shows guidance and `/today` shows active assignments and `/mytasks` shows a compact summary
- `/send_assignment` selects and submits work and `/vocab` lists words and `/vocab_review` starts review
- `/vocab_add` adds a word and `/vocab_del` deletes one and `/lang` changes language
- `/del` deletes current user submissions and `/whoami` shows ids and roles and `/cancel` cancels work and `/help` shows help

### Teachers in private chat

- `/new_assign` creates and announces work and `/review` reviews a selected group and `/admins` manages teachers and owners
- `/sync` checks all groups and members and `/status` shows group status and `/del` deletes assignments for everyone
- `/lang` changes language and `/cancel` cancels work and `/help` shows help

### Admins in a group

- `/setup` registers or reactivates and `/add_member` adds and `/remove_member` revokes access and `/set_role` changes roles
- `/members` lists registered members and `/sync` synchronizes members with Telegram
- `/forget_group` deactivates while preserving history and `/delete_group` permanently deletes all records and `/help` shows help

## Development and tests

```bash
npm ci
npm test
npm run build
```

Tests use in memory SQLite and the mocked SDK while frontend tests cover views and sheets and upload and locale and focus

The platform accepts at most 100 modules so new features should extend existing modules when practical and imports inside `tgcloud` need the `.js` extension and module names cannot contain dots

All timestamps are stored in UTC and converted to the group timezone only for display

## License

This project is licensed under the GNU Affero General Public License `v3.0` with SPDX identifier `AGPL-3.0`

The canonical license text is available at `https://www.gnu.org/licenses/agpl-3.0.html`

The Estedad font license is included separately in `webapp/static/fonts/LICENSE-Estedad.txt`

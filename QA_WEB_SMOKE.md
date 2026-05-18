# QA_WEB_SMOKE.md — Smoke Test Checklist

Run with: `NEXT_PUBLIC_DEMO_MODE=1 npm run dev` (demo mode, no backend needed)

---

## Pre-flight

- [ ] `npm ci` — no errors
- [ ] `npm run build` — exits 0, no fatal errors
- [ ] `npm run dev` — starts on http://localhost:3000

---

## 1. Map Loads with Markers

- [ ] Open http://localhost:3000
- [ ] Map tab is active by default
- [ ] Leaflet map renders (CartoDB tiles visible)
- [ ] Worker markers visible (blue/purple dots)
- [ ] Task markers visible (gold/red dots)
- [ ] Click a worker marker → popup shows name, rating, skills
- [ ] Click a task marker → popup shows title, amount
- [ ] Map legend visible in bottom-left corner

## 2. Worker List

- [ ] Click "Workers" tab
- [ ] Worker cards render with name, skills, rating, hourly rate
- [ ] Stats banner shows "Available now: X workers"
- [ ] Click a worker card → bottom sheet opens with details

## 3. Task List

- [ ] Click "Tasks" tab
- [ ] Task cards render with title, amount, location, time
- [ ] Urgent tasks (when=now) appear in separate section with red indicator
- [ ] "Available Tasks" section shows non-urgent tasks
- [ ] Potential earnings card visible at bottom

## 4. Create Task/Shift (Employer)

- [ ] Navigate to /employer/create-shift
- [ ] Step 1: Enter title → Next enabled
- [ ] Step 2: Select urgency, date, city → Next enabled
- [ ] Step 3: Set hourly rate, workers needed → Next enabled
- [ ] Step 4: Review summary shows all entered data → Publish button visible
- [ ] Click Publish → toast "Shift created (demo)!" appears (demo mode)

## 5. Task Detail View

- [ ] Navigate to /worker/shifts/[id] (or click shift from feed)
- [ ] Hero section: title, employer name, verified badge
- [ ] Quick stats: hourly rate, duration, total estimate
- [ ] Details section: location, date, time, spots available
- [ ] Requirements section: badges for car/tools/team
- [ ] Employer info: avatar, name, rating, review count
- [ ] Match breakdown: criteria with checkmarks

## 6. Contact / Respond Actions

- [ ] In shift detail, bottom CTA bar visible
- [ ] Phone button (left) → triggers tel: link
- [ ] WhatsApp button (green, middle) → opens wa.me link with pre-filled message
- [ ] Apply button (right) → shows loading, then success toast (demo mode)

## 7. Online/Offline Toggle

- [ ] On home page, availability toggle visible at bottom
- [ ] Toggle shows "Offline" by default
- [ ] Tap toggle → switches to "Online" with green pulsing dot
- [ ] Header mini-toggle also reflects state
- [ ] Tap again → back to "Offline"

## 8. Multi-language + RTL

- [ ] Find language switcher (profile/settings or header)
- [ ] Switch to Hebrew (HE) → layout flips to RTL
- [ ] Text appears in Hebrew
- [ ] Switch to Arabic (AR) → layout stays RTL, text in Arabic
- [ ] Switch to Russian (RU) → layout returns to LTR, text in Russian
- [ ] Switch to English (EN) → LTR, English text

## 9. Offline Demo Mode

- [ ] Set `NEXT_PUBLIC_DEMO_MODE=1` in .env.local
- [ ] Stop any backend/database
- [ ] `npm run dev`
- [ ] Home page loads without errors (no auth required)
- [ ] Map shows seed workers and tasks
- [ ] Create shift works (stores in Zustand, no API call)
- [ ] All UI functional without network

## 10. Build + Deploy Readiness

- [ ] `npm run build` passes
- [ ] No console errors in browser (dev mode)
- [ ] No hydration mismatches
- [ ] All static pages generate (35 pages in build output)

---

## Results

| Test | Pass? | Notes |
|------|-------|-------|
| Map loads | | |
| Worker list | | |
| Task list | | |
| Create shift | | |
| Detail view | | |
| Contact/respond | | |
| Toggle | | |
| i18n/RTL | | |
| Demo mode | | |
| Build | | |

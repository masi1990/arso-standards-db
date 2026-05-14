# Analytics Slide Automation

This script generates analytics slides from live API data in two formats:
- Local PowerPoint (`.pptx`)
- Google Slides presentation

## Commands

Run from `frontend/`:

- `npm run slides:build` -> build both PPTX and Google Slides
- `npm run slides:pptx` -> build PPTX only
- `npm run slides:google` -> build Google Slides only

## Required environment variables

### API source
- `SLIDES_API_BASE_URL` (optional, default: `http://127.0.0.1:8000/api`)

### Google Slides
- `GOOGLE_APPLICATION_CREDENTIALS` (required for Google output)  
  Absolute path to your Google service account JSON key file.

- `GOOGLE_SLIDES_PRESENTATION_ID` (optional)  
  If set, slides are added to this existing presentation; otherwise a new one is created.

- `GOOGLE_SLIDES_SHARE_WITH` (optional)  
  Email address to grant writer access automatically.

## Output

- PPTX is saved under `frontend/exports/`
- Google Slides URL is printed in terminal on success

## Notes

- Service account must have Google Slides API and Drive API enabled in the GCP project.
- For existing deck updates, share the target presentation with the service account email.

# Deploying Clipora to Firebase Hosting + Cloud Run

## 1. Frontend (Firebase Hosting — Live Now)
The React + Vite frontend is configured in `firebase.json` and `.firebaserc` for project `clipora-studio-live`:
```bash
cd frontend
npm run build
cd ..
firebase deploy --only hosting --project clipora-studio-live
```

## 2. Backend (Google Cloud Run — Python + FFmpeg + Whisper + OpenCV)
Because Clipora's backend requires `FFmpeg`, `yt-dlp`, `faster-whisper`, and `OpenCV`, deploy `backend/Dockerfile` to Cloud Run (requires `gcloud` CLI and Blaze billing enabled on `clipora-studio-live`):

```bash
gcloud config set project clipora-studio-live
gcloud services enable run.googleapis.com cloudbuild.googleapis.com
gcloud run deploy clipora-api \
  --source backend \
  --region us-central1 \
  --allow-unauthenticated \
  --memory 2Gi \
  --cpu 2 \
  --timeout 300
```

## 3. Connect `/api/**` Rewrite to Cloud Run
Once `clipora-api` is deployed, replace `firebase.json` with `firebase.cloudrun.json` and redeploy Hosting:

```bash
cp firebase.cloudrun.json firebase.json
firebase deploy --only hosting --project clipora-studio-live
```


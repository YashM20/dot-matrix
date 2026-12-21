visitor: Mirror and Shadow now process live webcam frames in a background worker so the page stays smooth while the camera runs.
engineering: Live camera frames for mirror-camera and mirror-shadow transfer VideoFrame or ImageBitmap handles to the sampling worker with busy-frame dropping and a main-thread fallback; Hand Pond stays on the main thread (#794).

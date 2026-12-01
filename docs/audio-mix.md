# App and race audio

The app plays only the supplied MP3 recordings. Generated engine, tyre, wind, nitro, refueling, countdown and finish sounds are disconnected from runtime playback; no AudioContext or generated car voices are created. Older synthesis modules/assets remain as inactive source material with their credits.

## Background music

`public/audio/main.mp3` is an unchanged copy of the user's full `main.mp3`. It plays from beginning to end and loops across screens. The header slider controls 0-100% volume, initially 18%. Mute/resume preserves position. The small restart icon beside the music button rewinds the same player to the beginning and starts playback, preserving the selected volume and racing fade. If browser autoplay is blocked, the first click or keypress unlocks playback.

When racing begins after GO, background music fades to zero over 800 ms so only the race recording is audible. It continues silently at the same position while the race is active. Pausing, finishing, receiving DNF or leaving the race restores the latest chosen music level over 800 ms. Adjusting its slider during a race does not override the zero-volume racing mix, and restoration never unmutes an explicitly muted player. Fade timers are cancelled when interrupted or unmounted.

## Race recording

`public/audio/race.mp3` is an unchanged copy of the user's race recording. One HTML audio element streams it per race session, avoiding decoding the entire file into memory. Start/Resume/Enable sound unlock it silently during the gesture; audible playback begins only in the running phase after GO. It pauses with the session, race mute and refueling; resuming preserves position. New races, restarts, finished sessions and rewinds reset it to zero. The player's finish or DNF also stops it. It loops while racing and uses the race Master volume slider, initially 20%. An explicit race mute survives pause and restart. Leaving the session releases the stream.

## Assets and verification

Run `python experiments/build-background-audio.py` to copy both original recordings and verify their SHA-256 hashes. No cutting, transcoding or FFmpeg is required. Original attribution information and legacy licenses are recorded in `public/audio/CREDITS.txt` and `public/audio/licenses`.

Tests cover MP3-only playback without AudioContext or generated-sample requests, race lifecycle and restart behavior, foreground/background transitions, volume and mute preservation, autoplay recovery, navigation, StrictMode cleanup and late playback promises. Subjective listening remains a speaker/headphone check.

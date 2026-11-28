#!/bin/bash
# wav -> small mp3s. SFX: mono 44.1k 64kbps. Music: stereo 44.1k 96kbps.
set -e
cd "$(dirname "$0")"; mkdir -p sfx music
for f in wav/*.wav; do n=$(basename "$f" .wav)
  case $n in menu_theme|ambient_loop) ffmpeg -y -loglevel error -i "$f" -ac 2 -ar 44100 -c:a libmp3lame -b:a 96k -map_metadata -1 "music/$n.mp3";;
             *) ffmpeg -y -loglevel error -i "$f" -ac 1 -ar 44100 -c:a libmp3lame -b:a 64k -map_metadata -1 "sfx/$n.mp3";; esac
done

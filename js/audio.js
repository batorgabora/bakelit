/* ============================================================
   AUDIO — lyrics, arm image, tracklist highlight, playback
   (shuffle lives in shuffle.js, the lines marked "shuffle.js" call into it)
   ============================================================ */

/* fetch lyrics json for the current album if it exists */
async function loadLyrics(albumTitle) {
    try {
        const res = await fetch(`assets/lyrics/${albumTitle}.json`);
        if (!res.ok) throw new Error('not found');
        currentLyrics = await res.json();
    } catch {
        currentLyrics = {}; /* no lyrics file, just show nothing */
    }
}

/* show lyrics for the current track in #overlay-lyrics */
function showLyrics(trackName) {
    const lyricsEl = document.getElementById('overlay-lyrics');
    if (!lyricsEl) return;
    const text = currentLyrics[trackName];
    if (text) {
        lyricsEl.textContent = text;
        lyricsEl.style.display = 'block';
    } else {
        lyricsEl.textContent = '';
        lyricsEl.style.display = 'none';
    }
}

/* switch arm image to show arm down (playing) or up (stopped).
   guard prevents reloading the image if it's already correct */
function setPlayerImage(playing) {
    if (!arm) return;
    const target = playing ? 'assets/kar rajta.png' : 'assets/kar oldalt.png';
    if (!arm.src.includes(playing ? 'kar rajta' : 'kar oldalt')) {
        arm.src = target;
    }
}

/* highlight the active track in the tracklist.
   guards against side-label paragraphs which aren't tracks */
function restoreHighlight() {
    const isLight = document.body.classList.contains('light-mode');
    document.querySelectorAll('#overlay-tracklist p:not(.side-label)').forEach((p, i) => {
        p.style.color = i === trackIndex
            ? (isLight ? 'rgba(0, 0, 0, 0.9)' : '#cbc2b3')
            : (isLight ? 'rgba(33, 31, 25, 0.5)' : 'rgba(228, 224, 218, 0.5)');
    });
}

/* stop: no sound, no spinning, arm up */
function stopPlayback() {
    audio.pause();
    spinner.classList.remove('playing');
    setPlayerImage(false);
}


/* ============================================================
   PLAYBACK
   ============================================================ */

let pendingSong = null; /* { index, trackName } of the file just loaded, until songStarted() has run for it */

/* everything that happens once a song really starts: shuffle memory, navbar ♪,
   spinner, arm, tracklist highlight, lyrics, song name.
   runs from play().then and from the audio 'playing' event, whichever comes first, once per song.
   play().then alone misses it when playback is paused while the song is still loading and resumed
   later (lock screen, headphones, spinner tap) — then the old song name stayed on screen */
function songStarted() {
    if (!pendingSong) return; /* already done for this song */
    const { index, trackName } = pendingSong;
    pendingSong = null;

    shuffleTrackStarted(index, trackName); /* shuffle.js: remember the song, keep the overlay on it */
    highlightNowPlaying();                 /* filters.js: mark the playing album, artist, year, label in the navbar */

    spinner.classList.add('playing');
    spinner.classList.add('active'); /* reveal spinner on first play */
    setPlayerImage(true);
    restoreHighlight();
    showLyrics(trackName);
    currentsong.textContent = trackName;
}
audio.addEventListener('playing', songStarted);

/* plays a specific track by index from the current album.
   if the file is missing, skips in the given direction automatically.
   when the album runs out of songs, shuffle switches on and keeps the music going */
function playTrack(index, direction = 1) {
    if (index < 0) return;
    if (index >= currentTracks.length) {
        if (!shuffleAlbumEnded()) stopPlayback(); /* shuffle.js takes over, or just stop */
        return;
    }
    const trackName = currentTracks[index];
    const paddedNum = String(index + 1).padStart(2, '0');
    //const trackSrc = `assets/audio/${currentAlbumTitle}/${paddedNum} ${trackName}.flac`;
    const trackSrc = `assets/audio/${encodeURIComponent(currentAlbumTitle)}/${paddedNum} ${encodeURIComponent(trackName)}.flac`;

    pendingSong = { index, trackName }; /* songStarted() names it once it really plays */
    audio.src = trackSrc;
    audio.load();
    audio.play()
        .then(songStarted)
        .catch((err) => {
            /* a newer track started loading before this one could play: nothing to do */
            if (err.name === 'AbortError') return;
            /* browser blocked playback (e.g. autoplay rules): stop instead of skipping everything */
            if (err.name === 'NotAllowedError') {
                stopPlayback();
                return;
            }

            /* file missing — skip in the given direction (in shuffle: another random song) */
            console.warn(`skipping track ${paddedNum} ${trackName}: not found`);
            if (shuffleTrackMissing(index, trackName)) return; /* shuffle.js: in shuffle, try another random song */
            trackIndex += direction;
            playTrack(trackIndex, direction);
        });
}

/* automatically advance to next track when current one ends */
audio.onended = () => {
    nextTrack(); /* shuffle.js: random in shuffle, otherwise the next one on the album */
};


/* keyboard controls — space toggles play/pause,
   arrows skip tracks or restart current (S for shuffle is in shuffle.js) */
document.addEventListener('keydown', (e) => {

    if (e.code === 'Space') {
        e.preventDefault();
        if (audio.paused) {
            audio.play();
            spinner.classList.add('playing');
            setPlayerImage(true);
        } else {
            audio.pause();
            spinner.classList.remove('playing');
            setPlayerImage(false);
        }
    }

    if (e.code === 'ArrowRight') {
        e.preventDefault();
        nextTrack();     /* shuffle.js */
    }

    if (e.code === 'ArrowLeft') {
        e.preventDefault();
        if (audio.currentTime > 3) {
            audio.currentTime = 0;
        } else {
            previousTrack(); /* shuffle.js */
        }
    }

});
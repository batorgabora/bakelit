/* ============================================================
   SHUFFLE — random songs from the whole collection
   loaded after audio.js; audio.js calls the hooks at the bottom
   (shuffleTrackStarted, shuffleTrackMissing, shuffleAlbumEnded)
   and nextTrack / previousTrack for the arrows and when a song ends.
   no file list needed: like normal playback it just tries songs.
   it checks a few random songs at once with a HEAD request (headers only,
   no download) and remembers which exist, so missing ones are tried once per visit
   ============================================================ */

/* how much more likely shuffle picks another album by the same artist (1 = no preference) */
const SAME_ARTIST_WEIGHT = 4;
/* how many random songs to check at once when looking for one that exists */
const PROBE_BATCH = 12;

let failedInARow = 0;          /* shuffle picks that failed to load in a row, to give up when offline */
let shuffleRequest = 0;        /* counts shuffle requests, only the newest one may start a song */
const missingAudio = new Set(); /* songs whose file turned out not to exist (this visit) */
/* availableAudio (declarations.js) = songs we know exist: played once or checked */

/* every album on the page, read once from the covers' data attributes */
const library = [...document.querySelectorAll('.cover')].map(cover => ({
    cover,
    title: cover.dataset.title,
    artists: cover.dataset.artist.split('&').map(a => a.trim()),
    tracks: cover.dataset.tracks ? cover.dataset.tracks.split(',').map(t => t.trim()) : []
}));

/* "album/01 track name.flac", used to remember songs */
function trackKey(albumTitle, index, trackName) {
    const paddedNum = String(index + 1).padStart(2, '0');
    return `${albumTitle}/${paddedNum} ${trackName}.flac`;
}

/* same path playTrack loads */
function trackSrc(albumTitle, index, trackName) {
    const paddedNum = String(index + 1).padStart(2, '0');
    return `assets/audio/${encodeURIComponent(albumTitle)}/${paddedNum} ${encodeURIComponent(trackName)}.flac`;
}

/* every song shuffle may still play: not known missing, not played yet this visit.
   other albums by the artist playing now get SAME_ARTIST_WEIGHT */
function shuffleCandidates() {
    const playing = library.find(a => a.title === currentAlbumTitle);
    const playingArtists = playing ? playing.artists : [];
    const candidates = [];
    library.forEach(album => {
        const sameArtist = album.title !== currentAlbumTitle
            && album.artists.some(a => playingArtists.includes(a));
        album.tracks.forEach((name, index) => {
            const key = trackKey(album.title, index, name);
            if (missingAudio.has(key) || playedKeys.has(key)) return;
            candidates.push({ album, index, name, key, weight: sameArtist ? SAME_ARTIST_WEIGHT : 1 });
        });
    });
    return candidates;
}

/* take `count` different songs at random, weighted (a same-artist song counts SAME_ARTIST_WEIGHT times) */
function sampleCandidates(candidates, count) {
    const pool = candidates.slice();
    const picked = [];
    while (picked.length < count && pool.length) {
        let r = Math.random() * pool.reduce((sum, c) => sum + c.weight, 0);
        let i = pool.findIndex(c => (r -= c.weight) < 0);
        if (i < 0) i = pool.length - 1;
        picked.push(pool.splice(i, 1)[0]);
    }
    return picked;
}

/* does this song's file exist? 'found', 'missing', or 'offline' if the request failed */
function checkAudio(c) {
    if (availableAudio.has(c.key)) return Promise.resolve('found');
    return fetch(trackSrc(c.album.title, c.index, c.name), { method: 'HEAD' })
        .then(res => {
            if (res.ok) {
                availableAudio.add(c.key);
                return 'found';
            }
            missingAudio.add(c.key);
            return 'missing';
        })
        .catch(() => 'offline');
}

/* find a random song that exists: check a batch at once, repeat until one is found */
async function findRandomTrack() {
    for (let round = 0; round < 100; round++) {
        let candidates = shuffleCandidates();
        if (!candidates.length && playedKeys.size) {
            /* everything has been played: start over, but not with the song that just played */
            playedKeys.clear();
            if (currentAlbumTitle) playedKeys.add(trackKey(currentAlbumTitle, trackIndex, currentTracks[trackIndex] || ''));
            candidates = shuffleCandidates();
        }
        if (!candidates.length) return null;

        const batch = sampleCandidates(candidates, PROBE_BATCH);
        const results = await Promise.all(batch.map(checkAudio));
        const found = batch.find((c, i) => results[i] === 'found'); /* batch is already in random order */
        if (found) return found;
        if (results.every(r => r === 'offline')) return null;      /* no connection, give up */
    }
    return null;
}

/* make another album the current one (tracks + lyrics) without touching the overlay */
function switchAlbum(album) {
    if (album.title === currentAlbumTitle) return Promise.resolve();
    currentAlbumTitle = album.title;
    currentTracks = album.tracks;
    return loadLyrics(album.title);
}

/* play a song from any album. if the user opened another album
   while the lyrics were loading, theirs wins and this is dropped */
function playFromAlbum(album, index, direction = 1) {
    switchAlbum(album).then(() => {
        if (currentAlbumTitle !== album.title) return;
        trackIndex = index;
        playTrack(trackIndex, direction);
    });
}

/* shuffle: play a random song, or stop if there is nothing playable */
function playRandomTrack() {
    const request = ++shuffleRequest;
    const albumBefore = currentAlbumTitle;
    const srcBefore = audio.src;
    findRandomTrack().then(pick => {
        /* something else started meanwhile (newer skip, album or track click): drop this one */
        if (request !== shuffleRequest || currentAlbumTitle !== albumBefore || audio.src !== srcBefore) return;
        if (!pick) {
            stopPlayback();
            return;
        }
        playFromAlbum(pick.album, pick.index);
    });
}

/* shuffle on/off: button, S key, and automatically when an album runs out of songs */
function setShuffle(on) {
    shuffleOn = on;
    shuffleBtn.classList.toggle('on', on);
    shuffleBtn.setAttribute('aria-pressed', on);
    /* the icon swaps in css: #shuffle = unshuffled.png, #shuffle.on = shuffled.png */
}
shuffleBtn.addEventListener('click', (e) => {
    e.stopPropagation(); /* don't let the click-out handler close the navbar */
    setShuffle(!shuffleOn);
});
document.addEventListener('keydown', (e) => {
    if (e.code === 'KeyS') {
        setShuffle(!shuffleOn);
    }
});

/* next song: random in shuffle, otherwise the next one on the album
   (playTrack switches shuffle on by itself when the album runs out) */
function nextTrack() {
    if (shuffleOn) {
        playRandomTrack();
    } else {
        trackIndex++;
        playTrack(trackIndex, 1);  /* skip forwards if missing */
    }
}

/* previous song: in shuffle go back through what actually played,
   otherwise the previous one on the album */
function previousTrack() {
    if (shuffleOn && playHistory.length > 1) {
        playHistory.pop(); /* the song playing now */
        const prev = playHistory[playHistory.length - 1];
        const album = library.find(a => a.title === prev.title);
        if (album) playFromAlbum(album, prev.index, -1);
    } else {
        trackIndex = Math.max(0, trackIndex - 1);
        playTrack(trackIndex, -1); /* skip backwards if missing */
    }
}


/* ============================================================
   HOOKS — called from playTrack in audio.js
   ============================================================ */

/* a song started playing */
function shuffleTrackStarted(index, trackName) {
    failedInARow = 0;

    /* overlay open on another album (shuffle moved on)? show the one playing now.
       non-bubbling click so the click-out handler doesn't reset filters / navbar */
    if (overlay.style.display === 'flex' && overlayTitle.textContent !== currentAlbumTitle) {
        const playingCover = library.find(a => a.title === currentAlbumTitle)?.cover;
        if (playingCover) playingCover.dispatchEvent(new Event('click'));
    }

    /* remember the song: it exists, shuffle won't repeat it, left arrow can go back to it */
    availableAudio.add(trackKey(currentAlbumTitle, index, trackName));
    playedKeys.add(trackKey(currentAlbumTitle, index, trackName));
    const last = playHistory[playHistory.length - 1];
    if (!last || last.title !== currentAlbumTitle || last.index !== index) {
        playHistory.push({ title: currentAlbumTitle, index });
    }
}

/* a song's file is missing. returns true if shuffle dealt with it
   (played another random song), false = audio.js skips to the next one as usual */
function shuffleTrackMissing(index, trackName) {
    /* remember it's missing so shuffle doesn't try it again */
    availableAudio.delete(trackKey(currentAlbumTitle, index, trackName));
    missingAudio.add(trackKey(currentAlbumTitle, index, trackName));
    if (!shuffleOn) return false;

    if (++failedInARow > 10) {
        stopPlayback(); /* probably offline, give up */
    } else {
        playRandomTrack();
    }
    return true;
}

/* the album ran out of songs. returns true if shuffle took over.
   only if something from this album actually played —
   an album with no audio files at all just stops, like before */
function shuffleAlbumEnded() {
    const last = playHistory[playHistory.length - 1];
    if (!last || last.title !== currentAlbumTitle) return false;
    setShuffle(true);
    playRandomTrack();
    return true;
}
// ============================================================
// SONG SCANNER (folder-scan local import)
// Identifies album covers (Gemini via /scan-cover) and reads ID3 tags
// (jsmediatags) from local audio, then matches each to a YouTube video
// (/search-youtube) so it can be added like any other song.
//
// Its own file, out of script.js, and joined into the app's script
// (/js/script.js, App\Support\AppBuild::SCRIPT) before script.js, like
// gif-maker.js. script.js wraps showScanModal and hideScanModal for the
// phone's back button (wrapModalPair) as it runs; they are declared at the
// top level, so in the one joined script they exist from the start,
// wherever this file sits. Nothing here runs on load; it only declares,
// and the script.js helpers it uses (postJsonRetrying, escapeHtml, the
// playlist state…) are reached only once you act. readTagsFromFile and
// cleanFilename are also used by the audio upload in script.js.
// ============================================================

let scanResults = [];

function showScanModal() {
    document.getElementById('scanModal').classList.add('active');
    resetScanModal();
}

function hideScanModal() {
    document.getElementById('scanModal').classList.remove('active');
    scanResults = [];
    window.mScanTarget = undefined; // the phone's Add songs → Snap sets it
}

// A phone camera photo is several MB, over the server's limit as base64:
// send large or unusual images as a JPEG of at most 1600px.
async function scanImagePayload(file) {
    const plain = /^image\/(jpeg|png|webp)$/.test(file.type) && file.size <= 1500000;
    if (!plain) {
        try {
            const bitmap = await createImageBitmap(file);
            const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            if (bitmap.close) bitmap.close();
            const url = canvas.toDataURL('image/jpeg', 0.85);
            return { image: url.split(',')[1], mimeType: 'image/jpeg' };
        } catch (e) { /* the browser can't decode it: send it as it is */ }
    }
    return { image: await fileToBase64(file), mimeType: file.type };
}

function resetScanModal() {
    document.getElementById('scanStep1').style.display = '';
    document.getElementById('scanStep2').style.display = 'none';
    document.getElementById('scanStep3').style.display = 'none';
    document.getElementById('scanFolderInput').value = '';
    document.getElementById('scanFilesInput').value = '';
    scanResults = [];
}

function setScanProgress(label, detail, percent) {
    document.getElementById('scanProgressLabel').textContent = label;
    document.getElementById('scanProgressDetail').textContent = detail;
    document.getElementById('scanProgressFill').style.width = percent + '%';
}

async function handleScanFiles(fileList) {
    const files = Array.from(fileList);
    const images = files.filter(f => f.type.startsWith('image/'));
    const audioFiles = files.filter(f => /\.(mp3|flac|m4a|ogg|wav|aac|wma)$/i.test(f.name));

    if (images.length === 0 && audioFiles.length === 0) {
        alert('No image or audio files found in the selected folder.');
        return;
    }

    // Switch to progress step
    document.getElementById('scanStep1').style.display = 'none';
    document.getElementById('scanStep2').style.display = '';
    scanResults = [];

    const totalItems = images.length + audioFiles.length;
    let processed = 0;

    // Process images via Gemini
    let coverError = '';
    for (const img of images) {
        setScanProgress(
            'Identifying album covers...',
            `Processing ${img.name}`,
            Math.round((processed / totalItems) * 100)
        );

        try {
            const payload = await scanImagePayload(img);
            const data = await postJsonRetrying('/scan-cover', payload, { retries: 3 });
            if (!data.success && data.error && !coverError) coverError = data.error;

            if (data.success && data.artist) {
                const songs = data.songs && data.songs.length > 0 ? data.songs : [data.album || 'Unknown'];
                for (const song of songs) {
                    scanResults.push({
                        artist: data.artist,
                        album: data.album || '',
                        title: song,
                        source: 'cover',
                        coverFile: img,
                        coverPreview: URL.createObjectURL(img),
                        youtube: null
                    });
                }
            }
        } catch (e) {
            console.warn('Scan cover error:', e);
        }

        processed++;
        // Rate limit between Gemini calls
        if (images.indexOf(img) < images.length - 1) {
            await new Promise(r => setTimeout(r, 500));
        }
    }

    if (coverError && !scanResults.length) showBulkToast(`Couldn’t identify the cover: ${coverError}`);

    // Process audio files
    for (const audio of audioFiles) {
        setScanProgress(
            'Reading audio files...',
            `Processing ${audio.name}`,
            Math.round((processed / totalItems) * 100)
        );

        try {
            const info = await readTagsFromFile(audio);
            scanResults.push({
                artist: info.artist,
                album: info.album || '',
                title: info.title,
                source: 'audio',
                coverPreview: info.coverUrl || null,
                youtube: null
            });
        } catch (e) {
            // Fallback to filename parsing
            const parsed = cleanFilename(audio.name);
            scanResults.push({
                artist: parsed.artist,
                album: '',
                title: parsed.title,
                source: 'audio',
                coverPreview: null,
                youtube: null
            });
        }

        processed++;
    }

    // Now search YouTube for each result
    for (let i = 0; i < scanResults.length; i++) {
        const r = scanResults[i];
        setScanProgress(
            'Searching YouTube...',
            `"${r.artist} - ${r.title}"`,
            Math.round(((totalItems + i) / (totalItems + scanResults.length)) * 100)
        );

        try {
            const query = `${r.artist} ${r.title} official audio`;
            const data = await postJsonRetrying('/search-youtube', { query }, { retries: 8 });

            if (data.success && data.results && data.results.length > 0) {
                r.youtube = data.results[0];
                r.youtubeOptions = data.results;
            }
        } catch (e) {
            console.warn('YouTube search error:', e);
        }

        // Small delay between YouTube searches
        if (i < scanResults.length - 1) {
            await new Promise(r => setTimeout(r, 300));
        }
    }

    setScanProgress('Done!', '', 100);
    showScanResults();
}

function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            // Strip data URL prefix to get raw base64
            const base64 = reader.result.split(',')[1];
            resolve(base64);
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function readTagsFromFile(file) {
    return new Promise((resolve, reject) => {
        if (typeof jsmediatags === 'undefined') {
            reject(new Error('jsmediatags not loaded'));
            return;
        }
        jsmediatags.read(file, {
            onSuccess: (tag) => {
                const t = tag.tags;
                let coverUrl = null;
                if (t.picture) {
                    const { data, format } = t.picture;
                    const bytes = new Uint8Array(data);
                    const blob = new Blob([bytes], { type: format });
                    coverUrl = URL.createObjectURL(blob);
                }
                resolve({
                    title: t.title || cleanFilename(file.name).title,
                    artist: t.artist || cleanFilename(file.name).artist,
                    album: t.album || '',
                    coverUrl
                });
            },
            onError: () => {
                reject(new Error('Could not read tags'));
            }
        });
    });
}

function cleanFilename(filename) {
    // Remove extension
    let name = filename.replace(/\.[^.]+$/, '');
    // Remove track numbers like "01 ", "01. ", "1 - "
    name = name.replace(/^\d+[\s.\-_]+/, '');
    // Try "Artist - Title" format
    if (name.includes(' - ')) {
        const parts = name.split(' - ');
        return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
    }
    return { artist: '', title: name.trim() };
}

function showScanResults() {
    document.getElementById('scanStep2').style.display = 'none';
    document.getElementById('scanStep3').style.display = '';

    const withYoutube = scanResults.filter(r => r.youtube);
    document.getElementById('scanResultsCount').textContent =
        `${withYoutube.length} of ${scanResults.length} songs matched`;

    const list = document.getElementById('scanResultsList');
    list.innerHTML = '';

    scanResults.forEach((r, i) => {
        const hasMatch = !!r.youtube;
        const div = document.createElement('div');
        div.className = 'scan-result-item' + (hasMatch ? '' : ' no-match');

        const thumb = r.coverPreview || (r.youtube ? r.youtube.thumbnail : '');
        // coverPreview is a locally-created blob: object URL; safeUrl() only allows
        // http(s) and would strip it, so pass blob: URLs through unchanged.
        const safeThumb = thumb && thumb.startsWith('blob:') ? thumb : safeUrl(thumb);
        const ytTitle = r.youtube ? r.youtube.title : 'No YouTube match found';
        const ytChannel = r.youtube ? r.youtube.channel : '';

        div.innerHTML = `
            <label class="scan-result-check">
                <input type="checkbox" data-index="${i}" ${hasMatch ? 'checked' : (hasMatch ? '' : 'disabled')} onchange="updateScanAddCount()">
            </label>
            <div class="scan-result-cover">
                ${thumb ? `<img src="${safeThumb}" alt="">` : '<div class="scan-result-no-cover">&#9834;</div>'}
            </div>
            <div class="scan-result-info">
                <div class="scan-result-title">${escapeHtml(r.title)}</div>
                <div class="scan-result-artist">${escapeHtml(r.artist)}${r.album ? ' &middot; ' + escapeHtml(r.album) : ''}</div>
                <div class="scan-result-source">${r.source === 'cover' ? 'Album cover' : 'Audio file'}</div>
            </div>
            <div class="scan-result-youtube">
                <div class="scan-result-yt-title">${escapeHtml(ytTitle)}</div>
                ${ytChannel ? `<div class="scan-result-yt-channel">${escapeHtml(ytChannel)}</div>` : ''}
                ${r.youtubeOptions && r.youtubeOptions.length > 1 ? `
                    <select class="scan-result-yt-select" onchange="changeScanYoutube(${i}, this.value)">
                        ${r.youtubeOptions.map((opt, j) => `<option value="${j}"${j === 0 ? ' selected' : ''}>${escapeHtml(opt.title)}</option>`).join('')}
                    </select>
                ` : ''}
            </div>
        `;
        list.appendChild(div);
    });

    updateScanAddCount();
}

function changeScanYoutube(index, optIndex) {
    const r = scanResults[index];
    if (r.youtubeOptions && r.youtubeOptions[optIndex]) {
        r.youtube = r.youtubeOptions[optIndex];
    }
}

function toggleScanSelectAll(checked) {
    document.querySelectorAll('#scanResultsList input[type="checkbox"]:not(:disabled)').forEach(cb => {
        cb.checked = checked;
    });
    updateScanAddCount();
}

function updateScanAddCount() {
    const checked = document.querySelectorAll('#scanResultsList input[type="checkbox"]:checked').length;
    document.getElementById('scanAddBtn').textContent = `Add ${checked} Song${checked !== 1 ? 's' : ''}`;
    document.getElementById('scanAddBtn').disabled = checked === 0;
}

async function scanAddSelected() {
    const checkboxes = document.querySelectorAll('#scanResultsList input[type="checkbox"]:checked');
    const indices = Array.from(checkboxes).map(cb => parseInt(cb.dataset.index));

    if (indices.length === 0) return;

    const btn = document.getElementById('scanAddBtn');
    btn.disabled = true;
    btn.textContent = 'Adding...';

    // The phone's Add songs → Snap names a playlist (its "To" line); a
    // playlist the phone only shows gets them without them playing
    const target = typeof window.mScanTarget === 'string' ? window.mScanTarget
        : (!listIsPlaying() ? String(listId()) : null);
    let added = 0;
    for (const i of indices) {
        const r = scanResults[i];
        if (!r.youtube) continue;

        const song = {
            title: r.title,
            artist: r.artist,
            album: r.album,
            cover: r.youtube.thumbnail || '',
            youtube_id: r.youtube.videoId
        };

        // No target: the playing list, named (the server's active playlist
        // can lag behind it). A named add leaves its saved song alone, as
        // this list's current song stays put too.
        const writeId = target !== null ? target : String(activePlaylistId);
        writeBegin(writeId);
        try {
            const resp = await fetch('/save-music', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'add', song, playlist: writeId })
            });
            const result = await resp.json();

            if (result.success) {
                added++;
                if (target === null) songsData.push(song);
                // Each loaded copy of the target list takes it (as it lands)
                else if (!joinList(target, song)) bumpSongCount(target);
                if (target === 'favorites') favoriteKeys.add(songPlayKey(song));
            }
        } catch (e) {
            console.warn('Error adding song:', e);
        } finally {
            writeEnd(writeId);
        }
    }

    // Update UI
    if (target === null) {
        // The playing list took them, which may not be the one on screen
        if (shuffleMode !== 'off') buildShuffleQueue();
        if (songsData === listSongs()) rebuildSongList();
        updateTrackCount(String(activePlaylistId), songsData);
    } else {
        const meta = playlistsMeta[target];
        if (target === 'favorites') updateFavoriteHearts();
        if (added && window.mToast) window.mToast(`Added ${added} to ${meta ? meta.name : 'your playlist'}`);
    }
    hideScanModal();
}

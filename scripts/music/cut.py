import subprocess, sys, json, re, numpy as np
work = sys.argv[1]; out = sys.argv[2]
SR = 22050; EX = 45.0
rows = [l.rstrip('\n').split('\t') for l in open(f'{work}/picks.tsv')]
manifest = []
for i, (station, title, kinds, moods) in enumerate(rows, 1):
    src = f'{work}/src/{i}.mp3'
    pcm = subprocess.run(['ffmpeg','-v','error','-i',src,'-ac','1','-ar',str(SR),'-f','f32le','-'], capture_output=True, check=True).stdout
    x = np.frombuffer(pcm, dtype=np.float32)
    dur = len(x) / SR
    hop = SR // 2
    n = len(x) // hop
    rms = np.array([np.sqrt(np.mean(x[j*hop:(j+1)*hop]**2) + 1e-12) for j in range(n)])
    ref = np.percentile(rms, 80)
    # start once the intro has built up: first half-second at 70% of the track's loud level
    start = 0.0
    for j in range(n):
        if rms[j] >= 0.7 * ref:
            start = max(0.0, j * 0.5 - 0.5); break
    if dur - start < EX:
        start = max(0.0, dur - EX)
    seg = x[int(start*SR):int((start+EX)*SR)]
    # energy: loudness plus how busy it is (spectral flux of short frames)
    fr = 1024
    frames = seg[:len(seg)//fr*fr].reshape(-1, fr) * np.hanning(fr)
    mag = np.abs(np.fft.rfft(frames, axis=1))
    flux = np.maximum(0, np.diff(mag, axis=0)).sum(axis=1)
    freqs = np.fft.rfftfreq(fr, 1/SR)
    centroid = float(np.median((mag*freqs).sum(axis=1) / (mag.sum(axis=1)+1e-9)))
    loud = float(np.sqrt(np.mean(seg**2)))
    busy = float(np.median(flux) / (np.median(mag.sum(axis=1))+1e-9))
    # tempo from the onset envelope autocorrelation, 70 to 180 BPM
    env = flux - flux.mean(); fps = SR / fr
    ac = np.correlate(env, env, 'full')[len(env)-1:]
    lags = np.arange(len(ac)); bpm_l = 60*fps/np.maximum(lags,1)
    ok = (bpm_l >= 70) & (bpm_l <= 180)
    bpm = float(bpm_l[ok][np.argmax(ac[ok])]) if ok.any() else 0
    slug = re.sub(r'[^a-z0-9]+', '-', title.lower()).strip('-')
    subprocess.run(['ffmpeg','-v','error','-y','-ss',f'{start:.2f}','-t',str(EX),'-i',src,'-af',f'afade=t=in:d=0.4,afade=t=out:st={EX-3}:d=3','-vn','-ac','2','-ar','44100','-b:a','112k','-map_metadata','-1',f'{out}/{slug}.mp3'], check=True)
    manifest.append(dict(id=slug, title=title, album=station.replace('_',':'), kinds=kinds.split(','), moods=moods.split(','), start=round(start,1), sourceSeconds=round(dur), loud=round(loud,4), busy=round(busy,4), centroid=round(centroid), bpm=round(bpm)))
    print(slug, round(start,1), round(dur), round(loud,3), round(busy,3), round(centroid), round(bpm), file=sys.stderr)
json.dump(manifest, open(f'{work}/analysis.json','w'), indent=1)

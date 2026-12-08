# ZAHU DJ — limpieza de pistas separadas con IA (Demucs)
# Quita los restos de voz que se cuelan en los instrumentos (y al revés) y el
# ruido metálico de baja intensidad que deja la separación. Las cuatro pistas
# limpias siguen sumando exactamente la canción original.
import sys, os
import numpy as np
import soundfile as sf

N, HOP = 4096, 1024
ALL = ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other']


def stft_block(x, starts, win):
    # x: (canales, muestras) -> (canales, tramas, bins)
    fr = np.stack([x[:, s:s + N] * win for s in starts], axis=1)
    return np.fft.rfft(fr, axis=-1)


def main(src_dir, out_dir, fuerza):
    os.makedirs(out_dir, exist_ok=True)
    NAMES = [n for n in ALL if os.path.exists(os.path.join(src_dir, n + '.wav'))]
    K = len(NAMES)
    data, sr = [], 44100
    for n in NAMES:
        a, sr = sf.read(os.path.join(src_dir, n + '.wav'), dtype='float32', always_2d=True)
        data.append(a.T)
    L = min(d.shape[1] for d in data)
    C = data[0].shape[0]
    pad = N
    X = [np.pad(d[:, :L], ((0, 0), (pad, pad + N))) for d in data]
    T = X[0].shape[1]
    win = np.hanning(N + 1)[:-1].astype(np.float32)
    out = [np.zeros_like(X[0]) for _ in NAMES]
    wsum = np.zeros(T, dtype=np.float32)
    starts_all = list(range(0, T - N, HOP))
    alpha = 1.0 + 1.0 * fuerza            # exponente de la máscara: más alto = separación más "dura"
    gate = 10 ** (-(38 - 10 * fuerza) / 10)  # restos muy débiles en la voz = artefactos
    blk = 256
    total = len(starts_all)
    prev = None
    for b0 in range(0, total, blk):
        st = starts_all[b0:b0 + blk]
        S = [stft_block(x, st, win) for x in X]                    # 4 x (C, F, K)
        mix = sum(S)
        P = np.stack([(np.abs(s) ** 2).sum(axis=0) for s in S])   # (4, F, K) potencia por pista
        # suavizado en el tiempo (evita el sonido "acuoso" de las máscaras)
        Ps = P.copy()
        Ps[:, 1:] = 0.5 * P[:, 1:] + 0.25 * P[:, :-1] + 0.25 * np.concatenate([P[:, 2:], P[:, -1:]], axis=1)
        if prev is not None:
            Ps[:, 0] = 0.5 * P[:, 0] + 0.5 * prev
        prev = P[:, -1]
        W = Ps ** alpha + 1e-20
        M = W / W.sum(axis=0, keepdims=True)
        # voz: elimina lo que está muy por debajo del resto de la voz en esa trama
        vmax = Ps[0].max(axis=1, keepdims=True) + 1e-20
        weak = Ps[0] < vmax * gate
        moved = M[0] * weak
        M[0] = M[0] - moved
        rest = M[1:].sum(axis=0) + 1e-12
        M[1:] = M[1:] + moved[None] * (M[1:] / rest[None])
        for i in range(K):
            Y = mix * M[i][None]
            fr = np.fft.irfft(Y, n=N, axis=-1) * win
            for j, s in enumerate(st):
                out[i][:, s:s + N] += fr[:, j]
        for s in st:
            wsum[s:s + N] += win ** 2
        print('ZAHU-PCT %d' % int(100 * min(total, b0 + blk) / total), flush=True)
    wsum[wsum < 1e-6] = 1
    for i, n in enumerate(NAMES):
        y = (out[i] / wsum)[:, pad:pad + L].T
        sf.write(os.path.join(out_dir, n + '.wav'), y.astype(np.float32), sr, subtype='FLOAT')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], float(sys.argv[3]) if len(sys.argv) > 3 else 0.6)

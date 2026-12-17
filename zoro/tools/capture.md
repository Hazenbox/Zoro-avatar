# Making the README's animations

Every GIF in the README, and the social card, is rendered by Zoro itself: a capture page drives seeded engines on a fixed 15 fps clock, so each frame is exact and the same on every run.

## 1. Render the frames

```bash
cd zoro
npm run capture          # the dev server, with frame saving switched on (ZORO_CAPTURE=1)
```

Open `http://localhost:5173/capture.html`, then in the browser console:

```js
await runAll()           // or runCapture("hero"), "follow", "states", "orb", "looks", "chat", "social"
```

Frames land in `.capture/<scene>/` at the repository root (it is gitignored). Frame saving only exists while `ZORO_CAPTURE=1` is set, and never in a build.

The scenes live in [`playground/capture.ts`](../playground/capture.ts): each is a short function, so a new one is easy to add.

## 2. Encode them

With [ffmpeg](https://ffmpeg.org), from the repository root:

```bash
for s in hero follow states orb looks chat; do
  ffmpeg -y -framerate 15 -i ".capture/$s/f%04d.png" \
    -vf "fps=12,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" \
    -loop 0 "assets/$s.gif"
done
cp .capture/social/f0000.png assets/social-card.png
cp .capture/social/f0000.png zoro/playground/public/social-card.png
```

960 px wide at 12 fps keeps each GIF around 1 to 3 MB while staying sharp in the README's column.

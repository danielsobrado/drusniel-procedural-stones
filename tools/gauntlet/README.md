# The gauntlet

How the Lab's rocks are improved: builders make them better, and critics who do
not know which picture is ours compare them with reference images until ours win.

1. **Bar.** Every piece has one reference image from [REFERENCES.md](REFERENCES.md).
2. **Builder.** One agent per piece, given [BRIEF.md](BRIEF.md) and its part of STATUS.md, in its own git worktree, branch and dev
   server port. It studies the reference beside our render, fixes the largest gap
   at its cause, captures, and hands back a capture command and an honest list of
   weaknesses. It never judges itself and never pushes.
3. **Capture.** `python3 tools/gauntlet/capture.py PORT OUT.png --preset KEY ...`
   renders a clean frame. It needs Playwright for Python with Chromium.
4. **Pair.** `python3 tools/gauntlet/pair.py ID OURS.png REFERENCE` matches size
   and compression, letters the two pictures at random and keeps the key apart.
5. **Critic.** A new agent each time, given only [JUDGE.md](JUDGE.md) and the pair.
   It picks one, scores both and lists the gaps of the weaker one.
6. **Loop.** If the reference wins, its list goes back to the builder word for
   word. If ours wins twice out of three, the piece is done. [STATUS.md](STATUS.md) keeps the score.
7. **Ship.** The orchestrator merges, runs `npm run pack:check` and
   `npm run build:app`, looks at the result, pushes `main` and deploys.

`python3 tools/gauntlet/mine.py PORT` breaks a rock with real clicks and checks that it falls apart, can be
picked up and leaves nothing behind.

Lessons so far:

- One verdict is not a win: the same pair can go either way. Call a piece won only
  when at least two of three independent critics pick ours.
- Give critics no hint of authorship, and read the key only after the verdict.
- A photograph can be told from a render at a glance. Photo scores show progress;
  the stylised packs are the fair fight.
- One largest gap fixed at its cause beats five patches.
- Check merged scenes again: moss, light and shape were tuned on separate branches.
- Software rendering says nothing about frame rate. Judge cost by triangles, draw
  calls and shader work, and measure on a real device.
- Two CPU cores support three or four builders at most.

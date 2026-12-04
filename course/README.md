# Saktum Academy source

- `lessons.py`: the course as data (16 lessons; commands, expected results, quizzes).
- `run_course.py`: runs every automated step in order on a fresh copy of `kit/` (needs a `saktum` command on PATH).
- `build_site.py`: generates the /learn pages and the kit download for the website.
- `kit/`: the practice kit learners download.

Run `python3 course/run_course.py` before each release: every command in the course must still work.

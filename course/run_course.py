# Runs every automated step of Saktum Academy, in order, on a fresh copy of the practice kit.
import os, re, shutil, signal, subprocess, sys, time
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "lessons.py")).read())
work = "/tmp/academy-run"; home = "/tmp/academy-home"
for d in (work, home): shutil.rmtree(d, ignore_errors=True)
shutil.copytree(os.path.join(os.path.dirname(__file__), "kit"), work); os.makedirs(home)
env = dict(os.environ, PATH="/home/claude/academy/bin:" + os.environ["PATH"], HOME=home, SAKTUM_SETUP_LAUNCHER='["saktum"]')
caps, bg, fails, ran = {}, [], [], 0
for n, les in enumerate(L, 1):
    for i, s in enumerate(les["steps"], 1):
        if s.get("run") not in ("yes", "bg") or not s.get("c"): continue
        cmd = re.sub(r"\{(\w+)\}", lambda m: caps.get(m.group(1), "MISSING_" + m.group(1)), s["c"])
        ran += 1
        if s["run"] == "bg":
            p = subprocess.Popen(cmd, shell=True, cwd=work, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True)
            bg.append(p); out = ""; t0 = time.time()
            while time.time() - t0 < 30:
                line = p.stdout.readline(); out += line
                if re.search(s.get("expect", "."), out): break
        else:
            r = subprocess.run(cmd, shell=True, cwd=work, env=env, input=s.get("stdin", ""), capture_output=True, text=True, timeout=180)
            out = r.stdout + r.stderr
        ok = re.search(s["expect"], out) is not None if s.get("expect") else True
        if s.get("cap"):
            m = re.search(s["cap"][1], out)
            if m: caps[s["cap"][0]] = m.group(1)
            else: ok = False
        print(f"{'PASS' if ok else 'FAIL'}  L{n:02d}.{i}  {cmd[:110]}")
        if not ok: fails.append((n, i, cmd, out[-1500:]))
for p in bg:
    try: os.killpg(p.pid, signal.SIGTERM)
    except ProcessLookupError: pass
print(f"\n{ran} automated steps, {len(fails)} failed")
for n, i, cmd, out in fails: print(f"\n===== L{n:02d}.{i} {cmd}\n{out}")
sys.exit(1 if fails else 0)

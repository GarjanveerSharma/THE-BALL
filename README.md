<p align="center">
  <a href="https://the-ball-neon.vercel.app/">
    <img src="docs/banner.svg" alt="The Ball. Slow C++ in. The fastest correct version out." width="100%">
  </a>
</p>

<p align="center">
  <a href="https://the-ball-neon.vercel.app/"><img src="https://img.shields.io/badge/Try_it_live-ff7a33?style=for-the-badge&logo=vercel&logoColor=white" alt="Try it live"></a>
  <a href="https://github.com/GarjanveerSharma/THE-BALL/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/GarjanveerSharma/THE-BALL/ci.yml?branch=main&style=for-the-badge&label=Tests" alt="Test status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-4a9fe0?style=for-the-badge" alt="MIT license"></a>
  <a href="https://github.com/GarjanveerSharma/THE-BALL/stargazers"><img src="https://img.shields.io/github/stars/GarjanveerSharma/THE-BALL?style=for-the-badge&color=f0c27a" alt="GitHub stars"></a>
</p>

Give The Ball a C++ program and a sample input. AI writes several new versions, real tests throw out the wrong ones, benchmarks time the rest, and the best becomes the parent of the next generation. At the end you get the fastest correct version and a before and after report.

**[Try it in your browser](https://the-ball-neon.vercel.app/playground)**. No install, no account, no API key.

This method is called **LLM-guided evolutionary code optimization**.

## How it works

```mermaid
flowchart LR
    A[Your C++ code] --> B[AI writes variants]
    B --> C{Compiles and gives<br/>the same output?}
    C -- No --> D[Rejected]
    C -- Yes --> E{Memory checks<br/>clean?}
    E -- No --> D
    E -- Yes --> F[Benchmark]
    F --> G[Best variants<br/>become parents]
    G -- Next generation --> B
    G -- Finished --> H[Final check on<br/>unseen inputs]
    H --> I[Best code and report]
```

**Best** means, in this order: correct, fast, low memory, short code.

## Features

- **No install needed.** On the website, C++ is compiled and run inside your own browser with clang and WebAssembly.
- **Real checks.** Every variant must compile, give the same output as your original, and pass extra checks for memory errors and undefined behaviour.
- **Generated tests.** AI writes a test input generator, from tiny edge cases to the maximum size.
- **Fair benchmarks.** Programs take turns on the heaviest inputs, and the median CPU time counts.
- **Live family tree.** Watch each generation in the browser or in the terminal.
- **Honest results.** If no variant is reliably better, your original is kept.
- **Free.** The website is free to use. The version for your computer works with a free Gemini API key, with Groq as an optional backup.

## Two ways to use it

| | [Website](https://the-ball-neon.vercel.app/playground) | On your computer |
|---|---|---|
| Install | Nothing | g++, Python, Node.js |
| Runs your code with | clang in your browser (WebAssembly) | g++ on your system |
| Memory checks | Overflow, null pointers, container indexes | Full AddressSanitizer and UBSan |
| `throw`, `try`, `catch` | Not supported | Supported |
| Size of `long` | 32 bits | 64 bits |
| AI limit | Shared free limit | Your own free key |

The first run on the website downloads the compiler (about 27 MB). A computer works better than a phone.

## Run it on your computer

You need **Linux** or **Windows with WSL**, plus g++, Python 3.10 or newer, and Node.js 20.11 or newer.

> On Windows, run everything inside WSL and clone into your Linux home folder, not `/mnt/c`.

**1. Install the engine**

```bash
sudo apt install -y g++ python3-venv git
git clone https://github.com/GarjanveerSharma/THE-BALL.git
cd THE-BALL
python3 -m venv .venv && source .venv/bin/activate
pip install -e ./engine -r backend/requirements.txt
```

**2. Add a free API key**

```bash
cp .env.example .env
```

Get a key from [Google AI Studio](https://aistudio.google.com/apikey), put it in `.env` as `GEMINI_API_KEY`, then check the setup:

```bash
theball doctor
```

**3. Start the engine**

```bash
uvicorn app.main:app --app-dir backend --port 8000 --timeout-graceful-shutdown 3
```

**4. Start the website** in a second terminal

```bash
cd THE-BALL/frontend
npm ci
npm run dev
```

Open <http://localhost:3000/playground>, press **Load the example**, then **Start evolving**.

<details>
<summary><b>Deploy your own website</b></summary>

1. Import the repository on [Vercel](https://vercel.com/new) and set **Root Directory** to `frontend`.
2. Add the environment variable `GEMINI_API_KEY`. `GROQ_API_KEY` is an optional backup. The keys stay on the server.
3. Deploy. The site uses the browser engine, so you do not need to host the Python engine.

To test this version on your computer, put `NEXT_PUBLIC_ENGINE=browser` and your key in `frontend/.env.local`.

Google's terms do not allow its free API plan for visitors in the EEA, Switzerland and the UK, so the AI route is turned off there.

</details>

## Use it from the terminal

```bash
theball run examples/two_sum_pairs/slow.cpp \
  -i examples/two_sum_pairs/input1.txt \
  --constraints "1 <= n <= 30000"
```

The best code and the report are saved in `theball-out/`.

| Option | Meaning | Default |
|---|---|---|
| `-i`, `--input` | Sample input file, can be repeated | required |
| `-g`, `--generations` | Maximum number of generations | 3 |
| `-p`, `--population` | Variants per generation | 4 |
| `--constraints` | Limits of the input, for better tests | none |
| `--time-limit` | Seconds per test | 5 |
| `--memory-limit` | Memory in MB | 512 |
| `--std` | C++ standard | gnu++17 |
| `--float-tolerance` | Allowed difference for decimal numbers | exact match |

## Project structure

```text
THE-BALL/
├── engine/     Python engine and command line tool
├── backend/    FastAPI server, SQLite storage, live updates
├── frontend/   Next.js website, with the browser engine in lib/browser
├── examples/   Slow programs to try
└── docker/     Container files
```

<details>
<summary><b>API endpoints</b></summary>

| Method | Path | What it does |
|---|---|---|
| GET | `/api/health` | Check the setup |
| POST | `/api/runs` | Start a run |
| GET | `/api/runs` | List runs |
| GET | `/api/runs/{id}` | One run with its variants and report |
| GET | `/api/runs/{id}/events` | Live updates (Server-Sent Events) |
| GET | `/api/runs/{id}/report.md` | Report as Markdown |
| GET | `/api/runs/{id}/best.cpp` | Download the best code |
| POST | `/api/runs/{id}/cancel` | Stop a run |
| DELETE | `/api/runs/{id}` | Delete a run |

Interactive docs: <http://localhost:8000/docs>

</details>

<details>
<summary><b>Run the tests</b></summary>

```bash
python -m pytest engine/tests backend/tests
cd frontend && npm run check && npm run build
```

The tests need no API key. The AI replies are scripted, but compiling, testing and benchmarking are real.

</details>

## Good to know

- **Tests cannot prove correctness.** Read the changes before you use the new code.
- **AI-written code runs on your computer.** On the website it stays inside the browser's sandbox. The local engine has time and memory limits, but that is not a real sandbox. An optional Docker mode is available with `THEBALL_SANDBOX=docker`.
- **Keep the engine on localhost.** It has no login, so never expose port 8000 to the internet.
- **Privacy.** Your code is sent to Gemini, or to Groq as backup, to create the variants. On free plans, Google may use it to improve its products, so share only code you are happy to share.

## Roadmap

- [x] C++
- [ ] Python
- [ ] Java
- [ ] Rust
- [ ] Go

## Contributing

Ideas, bug reports and pull requests are welcome. For a new language, start with [`engine/theball/languages/base.py`](engine/theball/languages/base.py). Please run the tests before you open a pull request.

## License

[MIT](LICENSE) © 2026 [Garjanveer Sharma](https://github.com/GarjanveerSharma)

<p align="center">If The Ball made your code faster, give it a ⭐</p>

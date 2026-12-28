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

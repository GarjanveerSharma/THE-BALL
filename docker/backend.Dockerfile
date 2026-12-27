# The whole backend in one container
FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY engine engine
COPY backend backend
RUN pip install --no-cache-dir ./engine -r backend/requirements.txt \
    && useradd --create-home ball && mkdir data && chown ball data
USER ball
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--app-dir", "backend", "--host", "0.0.0.0", "--port", "8000", "--timeout-graceful-shutdown", "3"]

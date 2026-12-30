# LEGIONS is standard library only: the image is the interpreter plus the
# game package and its static front end.
FROM python:3.13-alpine

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app
COPY run.py ./
COPY legions ./legions
COPY static ./static

# Nothing is written at runtime (battles live in memory), so run unprivileged.
USER nobody
EXPOSE 8216

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8216/api/scenarios || exit 1

ENTRYPOINT ["python", "run.py", "--host", "0.0.0.0", "--port", "8216", "--no-browser"]

FROM python:3.14-alpine

WORKDIR /app
COPY serve.py .
COPY web web

ENV BIND=0.0.0.0 PYTHONUNBUFFERED=1
EXPOSE 8767
USER nobody

HEALTHCHECK --interval=60s --timeout=5s --start-period=10s \
    CMD wget -qO /dev/null http://127.0.0.1:8767/config.json

CMD ["python3", "serve.py"]

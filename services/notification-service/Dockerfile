FROM python:3.13-slim
WORKDIR /app
RUN mkdir /state && chown 10001:10001 /state
COPY worker.py .
USER 10001:10001
CMD ["python", "-B", "worker.py"]

FROM stoplight/prism:5
COPY openapi.yaml /app/openapi.yaml
CMD ["mock", "-h", "0.0.0.0", "-p", "8080", "-m", "false", "/app/openapi.yaml"]

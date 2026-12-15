.PHONY: install build test lint clean serve

install:
	bun install

build:
	bun run scripts/build.ts

test:
	bun test

lint:
	bunx tsc --noEmit

clean:
	rm -rf dist

serve: build
	bunx serve dist

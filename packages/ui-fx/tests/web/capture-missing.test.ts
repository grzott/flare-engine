import { expect, mock, test } from 'bun:test';
import { modernScreenshotRasterizer } from '../../src/web/capture';

// In a file of its own: a mock of a module lasts for the whole process.
mock.module('modern-screenshot', () => {
  throw new Error('Cannot find package');
});

test('without modern-screenshot installed, its rasterizer rejects and names the package', async () => {
  const error = await modernScreenshotRasterizer().then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toContain('needs `modern-screenshot` installed');
  expect(String((error as Error).cause)).toContain('Cannot find package');
});

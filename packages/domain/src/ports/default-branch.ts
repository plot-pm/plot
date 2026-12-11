import type { DefaultBranchReading } from '../entities/default-branch.js';
import type { MainRunBlocking } from '../entities/main-run-blocking.js';
import type { PortResult } from '../port-result.js';

/**
 * Keeps the default-branch reading — one file per repository.
 *
 * FLEETD IS THE ONLY WRITER. The queue read and any other process read the
 * file and never write it: `rename` makes each write atomic, not the
 * read-fold-write sequence around it.
 */
export interface DefaultBranchStore {
  /**
   * Reads the reading.
   *
   * @returns `null` where there is no file or the file is not one this Plot
   *   knows (another `v`, unparseable); `failed` where the read itself broke.
   *   Null holds nothing.
   */
  read(): Promise<PortResult<DefaultBranchReading | null>>;

  /**
   * Replaces the reading, whole or not at all.
   *
   * @param reading - the reading to write.
   */
  write(reading: DefaultBranchReading): Promise<PortResult<void>>;
}

/**
 * Keeps the runs the default branch's head waits behind — one file per repository.
 *
 * The writer of the default-branch reading is its only writer.
 */
export interface MainRunBlockingStore {
  /**
   * Reads the file.
   *
   * @returns `null` where there is no file or it does not decode; `failed` where the read itself broke.
   */
  read(): Promise<PortResult<MainRunBlocking | null>>;

  /**
   * Replaces the file, whole or not at all.
   *
   * @param reading - the reading to write.
   */
  write(reading: MainRunBlocking): Promise<PortResult<void>>;

  /**
   * Removes the file.
   *
   * @returns `answered` where the file is gone or never existed; `failed` otherwise.
   */
  remove(): Promise<PortResult<void>>;
}

import { api } from '../services/api';

/** Checks that the folder is there and saves it as the one every session starts in. '' is the home folder. */
export async function saveLaunchFolder(folder: string): ReturnType<typeof api.updateConfig> {
  if (folder) {
    try {
      await api.listDirectory({ path: folder });
    } catch (err) {
      throw new Error(`Can't use this folder: ${err instanceof Error ? err.message : `not found: ${folder}`}`);
    }
  }
  try {
    return await api.updateConfig({ server: { defaultWorkingDirectory: folder } });
  } catch (err) {
    throw new Error(`Could not save the folder: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// The name of a file on its way to the disk: the name of the file it becomes, `.~` and six characters. A run that is
// killed during the write leaves it there, with the whole text in it.
const LEFTOVER = /\.~[0-9a-f]{6}$/;

// The line of a prune that counts them, beside the lines of the sources.
export const LEFTOVER_FILES = 'leftover files';

export const isLeftover = (path: string): boolean => LEFTOVER.test(path);

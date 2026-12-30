// A worker beside the program that converts message bodies (`body-child.ts`). A conversion holds the whole thread of that program,
// so it cannot see that the run which started it was killed, and would go on with nobody left to stop it. This worker sees it.
// It is a text and not a file of its own, so a program that is packed into one file has it too.
const LOOK_EVERY_MS = 1000;

const WATCH = `
  const parent = process.ppid;
  const isThere = () => {
    try {
      process.kill(parent, 0);
      return true;
    } catch (error) {
      return error.code === 'EPERM';
    }
  };
  setInterval(() => {
    if (!isThere()) process.kill(process.pid, 'SIGKILL');
  }, ${LOOK_EVERY_MS});
`;

export const watchParent = (): Worker => new Worker(URL.createObjectURL(new Blob([WATCH], { type: 'application/javascript' })));

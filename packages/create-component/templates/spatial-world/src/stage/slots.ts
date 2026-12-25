/** 素材槽名就是文件名去掉扩展名。平台按同一条规矩在 public/ 里找没绑的素材 */
export const slotOf = (file: string) => file.replace(/\.[^.]*$/, '');
export const slotsOf = (files: string[] = []) => Object.fromEntries(files.map(file => [slotOf(file), file]));

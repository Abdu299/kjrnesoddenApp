export async function registerOrderPush(_uid: string) {}
export async function unregisterOrderPush() {}
export function listenForOrderPush(_open: (id: string) => void, _openNotice: (title: string, body: string) => void) { return () => {}; }

export const createEventBroadcaster = <Client>({
  getClients,
  writeEvent,
}: {
  getClients: () => Set<Client>;
  writeEvent: <Payload>(client: Client, payload: Payload) => boolean;
}) => <Payload>(payload: Payload) => {
  const clients = getClients();
  for (const client of clients) {
    try {
      writeEvent(client, payload);
    } catch {
      clients.delete(client);
    }
  }
};

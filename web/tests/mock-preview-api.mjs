import { MockAgent, setGlobalDispatcher } from 'undici';

const agent = new MockAgent();
agent.disableNetConnect();
agent.get('https://api.nostter.app').intercept({ path: /.*/, method: 'GET' }).reply(404).persist();
setGlobalDispatcher(agent);

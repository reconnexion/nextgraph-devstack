import { checkEnvVar, unwrap } from './utils'
import { requestHandler, notifyHandler, statusChange } from './handler'
import ng from '@ng-org/nextgraph';

async function main(): Promise<void> {
  checkEnvVar('NGD_PEER_ID', 'Nextgraph daemon peer id')
  checkEnvVar('PLUGIN_PRIVKEY', 'this plugin\'s peer private key (from `ngcli gen-key`)')
  checkEnvVar('SERVICE_NAME', 'the service that this plugin will pretend to implement')
  await ng.init_headless({
    server_peer_id: unwrap(process.env.NGD_PEER_ID),
    client_peer_key: unwrap(process.env.PLUGIN_PRIVKEY),
    server_addr: '127.0.0.1:14400',
  })
  console.log('Register plugin...')
  const status = await ng.plugin_register(unwrap(process.env.SERVICE_NAME), requestHandler, notifyHandler)
  console.log('Done, status=', status)
  statusChange(unwrap(process.env.SERVICE_NAME), status)
  if (status === 'Denied') {
    console.error('The broker admin denied this plugin, giving up.')
    process.exit(1)
  }
}

main().catch((err) => {
  console.error('Failed with an uncaught exception:', err)
  process.exit(1)
})

import type { SqlRunner } from './sql_runner'
import { create_logger } from '../log'
import { CREATE_CHANGES_TABLE, CREATE_CHANGE_BATCHES_TABLE, CREATE_VERSION_TABLE, INSERT_INITIAL_VERSION } from './schema'

const log = create_logger('Sources Changes table')

export function create_changes_tables(runner: SqlRunner) {
	log.step('Prepping Changes table...')
	runner.run(CREATE_CHANGES_TABLE)

	log.step('Prepping ChangeBatches table...')
	runner.run(CREATE_CHANGE_BATCHES_TABLE)

	log.step('Prepping Version table...')
	runner.run(CREATE_VERSION_TABLE)
	runner.run(INSERT_INITIAL_VERSION)
}

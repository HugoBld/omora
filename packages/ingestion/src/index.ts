export * from './adapter-registry.js';
export {
  WordPressApiAdapter,
  parseCityAndZip,
  stripHtml,
} from './adapters/wordpress/wordpress.adapter.js';
export {
  DEFAULT_PROPERTY_TYPE_MAP,
  type WordPressSourceConfig,
} from './adapters/wordpress/config.js';
export {
  extractMappedFields,
  type FieldMapping,
  type MappableField,
} from './adapters/wordpress/field-mapping.js';
export {
  fetchWordPressPages,
  WordPressFetchError,
  type WordPressFetchConfig,
} from './sources/wordpress/wordpress.client.js';
export {
  ingestSource,
  type IngestionSummary,
  type IngestSourceParams,
} from './pipeline/ingest-source.js';
export { consoleLogger, silentLogger, type Logger } from './logger.js';
export type { Enricher } from './enrichment/enricher.js';
export { SimulatedEnricher } from './enrichment/simulated-enricher.js';

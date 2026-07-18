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

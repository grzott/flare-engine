import { createMemoryAdapter } from '../src/memory-adapter.js';
import { describeAdapterContract } from './support/adapter-contract.js';

describeAdapterContract('memory-adapter', createMemoryAdapter);

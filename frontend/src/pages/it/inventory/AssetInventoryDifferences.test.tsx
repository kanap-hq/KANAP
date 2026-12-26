import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AssetExternalLink } from '../../../api/endpoints/assets';
import i18n from '../../../i18n';
import AssetInventoryDifferences from './AssetInventoryDifferences';

const link = (source: string, differs: AssetExternalLink['differs']): AssetExternalLink => ({ source, external_type: 'computer', external_url: null, state: 'linked', last_synced_at: null, differs });

describe('AssetInventoryDifferences', () => {
  beforeEach(async () => { await i18n.changeLanguage('en'); });

  it('gives both values and the source of each difference', () => {
    render(<AssetInventoryDifferences links={[
      link('glpi', [{ field: 'serial_number', recorded: 'AAA', read: 'BBB' }]),
      link('netbox', [{ field: 'operating_system', recorded: 'Debian 13', read: 'Debian 12' }]),
    ]} />);
    expect(screen.getAllByRole('listitem').map((node) => node.textContent)).toEqual([
      'GLPI gives another serial number: BBB instead of AAA.',
      'Netbox gives another operating system: Debian 12 instead of Debian 13.',
    ]);
  });

  it('says nothing when they agree', () => {
    const { container } = render(<AssetInventoryDifferences links={[link('glpi', [])]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

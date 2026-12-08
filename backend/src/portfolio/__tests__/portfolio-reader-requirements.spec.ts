import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { REQUIRE_ANY_LEVEL_KEY } from '../../auth/require-level.decorator';
import { PORTFOLIO_READER_REQUIREMENTS } from '../portfolio-reader-requirements';
import { PortfolioClassificationController } from '../portfolio-classification.controller';
import { PortfolioSkillsController } from '../portfolio-skills.controller';

/**
 * The lists of values of the portfolio (the classification lists, the skills and their categories)
 * open to the same reader as the contributor page: one constant, `PORTFOLIO_READER_REQUIREMENTS`,
 * and no controller keeps its own copy of it.
 */

const anyLevelOf = (proto: any, method: string) => {
  assert.equal(typeof proto[method], 'function', method);
  return Reflect.getMetadata(REQUIRE_ANY_LEVEL_KEY, proto[method]);
};

function testListsOfValuesOpenToTheSameReader() {
  const routes = [
    ['classification / all', PortfolioClassificationController.prototype, 'getAll'],
    ['skills', PortfolioSkillsController.prototype, 'list'],
    ['skills categories', PortfolioSkillsController.prototype, 'getCategories'],
  ] as const;

  for (const [name, proto, method] of routes) {
    assert.deepEqual(
      anyLevelOf(proto, method),
      PORTFOLIO_READER_REQUIREMENTS,
      `${name}: the route asks for the shared reader requirements`,
    );
  }
}

testListsOfValuesOpenToTheSameReader();
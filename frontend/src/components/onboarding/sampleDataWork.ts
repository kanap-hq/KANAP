import React from 'react';

/** What is running on the content of the workspace: the example loads, everything is erased, or nothing. */
export type SampleDataWork = 'loading' | 'resetting' | false;

/**
 * Handed by the layout to the page on screen, from the onboarding state. The shared grid reads it
 * instead of calling `useOnboarding`: a grid also works without a query client.
 */
export const SampleDataWorkContext = React.createContext<SampleDataWork>(false);

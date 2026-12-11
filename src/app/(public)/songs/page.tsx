import { Metadata } from 'next';
import SongFetch from './song-fetch';
import { Suspense } from 'react';
import Loading from 'components/loading';
import { lang } from 'utils/language';

export const metadata: Metadata = {
  title: 'Sångboken',
};

const SongsLayout = () => {
  return (
    <div className='flex max-w-lg flex-col gap-4'>
      <div className='mt-12 lg:mt-8'>
        <Suspense
          fallback={
            <Loading msg={lang('Hämtar sånger...', 'Fetching songs...')} />
          }
        >
          <SongFetch />
        </Suspense>
      </div>
    </div>
  );
};

export default SongsLayout;

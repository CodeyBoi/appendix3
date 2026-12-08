import GigForm from 'components/gig/form';
import { api } from 'trpc/server';

const AdminGig = async ({ params }: { params: { id: string } }) => {
  const gigId = params.id;
  const newGig = gigId === 'new';

  const [gig, gigTypes, sections] = await Promise.all([
    api.gig.getWithId.query({ gigId }),
    api.gigType.getAll.query(),
    api.section.getSections.query(),
  ]);

  return (
    <div className='flex flex-col gap-2'>
      {newGig ? <h2>Skapa spelning</h2> : <h2>Uppdatera spelning</h2>}
      <GigForm
        gig={gig ?? undefined}
        gigTypes={gigTypes.map((t) => t.name)}
        sections={sections.map((s) => ({ label: s.name, value: s.id }))}
      />
    </div>
  );
};

export default AdminGig;

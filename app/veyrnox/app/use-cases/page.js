import { AppNav } from '../../_components/NavBar';
import { Main } from '../../_components/Main';
import { caseTab, UseCaseDirectory } from '../../_components/UseCaseDirectory';
import styles from '../../_components/StudioFrame.module.css';

export async function generateMetadata({searchParams}) {
  const [,title]=caseTab((await searchParams).section);
  return {title};
}

export default async function WorkspaceUseCases({searchParams}) {
  const {section}=await searchParams;
  return <div className={styles.frame}>
    <AppNav active="templates"/>
    <Main className={styles.main}>
      <UseCaseDirectory section={section} workspace/>
    </Main>
  </div>;
}

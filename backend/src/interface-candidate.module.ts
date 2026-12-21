import { Module } from '@nestjs/common';
import { AppModule } from './app.module';
import { InterfaceEditorModule } from './interfaces/interface-editor.module';

@Module({ imports: [AppModule, InterfaceEditorModule] })
export class InterfaceCandidateModule {}

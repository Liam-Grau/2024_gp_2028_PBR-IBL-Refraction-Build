#version 460 core

layout (location = 0) in vec3 aPos;

uniform mat4 lightV;
uniform mat4 lightP;
uniform mat4 M;

void main()
{
	gl_Position = vec4(aPos, 1.0) * M * lightV * lightP;
}